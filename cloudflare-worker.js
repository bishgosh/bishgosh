/**
 * BISHSTIM survey -> Airtable bridge
 *
 * Deploy as a Cloudflare Worker.
 * Configure Worker variables:
 *   AIRTABLE_TOKEN  (Secret; Airtable PAT with data.records:write access to BISHSTIM base)
 *   ALLOWED_ORIGIN  (Variable; exact origin of the GitHub Pages site, e.g. https://bishgosh.github.io)
 */

const AIRTABLE_BASE_ID = "appSeVQHCpD10Kfqj";
const AIRTABLE_TABLE_ID = "tblG0mY6lyxoc1wHA";

const GROUPS = {
  "Health & Conditions": ["conditions", "conditions_other", "physical_health", "flare_frequency"],
  "Pain & Musculoskeletal Symptoms": ["pain_frequency", "pain_locations", "pain_locations_other", "pain_intensity", "musculoskeletal_symptoms", "musculoskeletal_symptoms_other", "pain_interference"],
  "Nervous System Regulation": ["dysregulation", "regulation_experiences", "regulation_experiences_other", "rest_transition", "stress_symptoms"],
  "Circulation, Heart Rate & Breathing": ["circulation_heart_breathing", "circulation_heart_breathing_other", "monitoring"],
  "Existing Products & Spending": ["products_tried", "products_tried_other", "device_purchase", "frustrations", "frustrations_other", "spending"],
  "BISHSTIM Concept Feedback": ["concept_interest", "potential_benefits", "potential_benefits_other", "appealing_features", "appealing_features_other", "barriers", "barriers_other"],
  "Purchase Interest & Final Thoughts": ["purchase_likelihood", "price", "price_other", "early_access", "unmet_needs", "confidence"]
};

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": origin || "null",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    }
  });
}

export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN;
    const origin = request.headers.get("Origin");

    if (!allowedOrigin || origin !== allowedOrigin) {
      return json({ error: "Origin not allowed." }, 403, allowedOrigin);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": allowedOrigin,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed." }, 405, allowedOrigin);
    }

    if (!env.AIRTABLE_TOKEN) {
      return json({ error: "The Airtable token is not configured on the Worker." }, 500, allowedOrigin);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "Invalid JSON payload." }, 400, allowedOrigin);
    }

    const answers = payload && payload.answers;
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
      return json({ error: "Survey answers are missing or invalid." }, 400, allowedOrigin);
    }

    const fields = {
      "Response": "BISHSTIM response " + new Date().toISOString(),
      "Submitted At": new Date().toISOString(),
      "Survey Version": "29-question survey",
      "Early Access Interest": String(answers.early_access || "")
    };

    for (const [fieldName, keys] of Object.entries(GROUPS)) {
      const section = {};
      for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(answers, key)) {
          section[key] = answers[key];
        }
      }
      fields[fieldName] = JSON.stringify(section);
    }

    fields["Full Answers (JSON)"] = JSON.stringify(answers);

    const airtableResponse = await fetch(
      `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${AIRTABLE_TABLE_ID}`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.AIRTABLE_TOKEN}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ records: [{ fields }] })
      }
    );

    const result = await airtableResponse.json().catch(() => ({}));
    if (!airtableResponse.ok) {
      return json({
        error: "Airtable could not save the response.",
        details: result.error?.message || result.error?.type || "Unknown Airtable error."
      }, 502, allowedOrigin);
    }

    return json({ success: true, recordId: result.records?.[0]?.id || null }, 200, allowedOrigin);
  }
};
