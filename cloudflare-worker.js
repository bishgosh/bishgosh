
/*
====================================================
 BISHSTIM - CLOUDFLARE WORKER
 Survey submission -> Airtable
====================================================

 REQUIRED CLOUDFLARE SETTINGS:

 1. AIRTABLE_TOKEN
    Type: Secret
    Value: Your Airtable Personal Access Token

 2. ALLOWED_ORIGIN
    Type: Variable
    Value: https://bishgosh.github.io

 NEVER put your Airtable token in this file
 or in your GitHub survey website.
====================================================
*/

const AIRTABLE_BASE_ID = "appSeVQHCpD10Kfqj";
const AIRTABLE_TABLE_ID = "tblG0mY6lyxoc1wHA";

const AIRTABLE_API_URL =
  `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${AIRTABLE_TABLE_ID}`;


/* ================================================
   SURVEY FIELD GROUPS
================================================ */

const GROUPS = {
  "Health & Conditions": [
    "conditions",
    "conditions_other",
    "physical_health",
    "flare_frequency"
  ],

  "Pain & Musculoskeletal Symptoms": [
    "pain_frequency",
    "pain_locations",
    "pain_locations_other",
    "pain_intensity"
  ],

  "Nervous System Regulation": [
    "dysregulation",
    "regulation_experiences",
    "regulation_experiences_other",
    "rest_transition",
    "stress_symptoms"
  ],

  "Circulation, Heart Rate & Breathing": [
    "circulation_heart_breathing",
    "circulation_heart_breathing_other"
  ],

  "Existing Products & Spending": [
    "monitoring",
    "products_tried",
    "products_tried_other",
    "device_purchase",
    "frustrations",
    "frustrations_other",
    "spending"
  ],

  "BISHSTIM Concept Feedback": [
    "concept_interest",
    "potential_benefits",
    "potential_benefits_other",
    "appealing_features",
    "appealing_features_other",
    "barriers",
    "barriers_other"
  ],

  "Purchase Interest & Final Thoughts": [
    "purchase_likelihood",
    "price",
    "price_other",
    "early_access",
    "unmet_needs",
    "confidence"
  ]
};


/* ================================================
   JSON RESPONSE HELPER
================================================ */

function json(data, status, origin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };

  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  headers["Access-Control-Allow-Methods"] =
    "GET, POST, OPTIONS";

  headers["Access-Control-Allow-Headers"] =
    "Content-Type";

  return new Response(JSON.stringify(data), {
    status,
    headers
  });
}


/* ================================================
   MAIN WORKER
================================================ */

export default {
  async fetch(request, env) {

    const allowedOrigin = env.ALLOWED_ORIGIN;
    const origin = request.headers.get("Origin");

    /* --------------------------------------------
       CHECK CONFIGURATION
    -------------------------------------------- */

    if (!allowedOrigin) {
      return json({
        success: false,
        error: "Cloudflare configuration error.",
        details: "ALLOWED_ORIGIN has not been configured."
      }, 500);
    }

    /* --------------------------------------------
       CORS PREFLIGHT
    -------------------------------------------- */

    if (request.method === "OPTIONS") {

      if (origin && origin !== allowedOrigin) {
        return json({
          success: false,
          error: "Origin not allowed."
        }, 403, allowedOrigin);
      }

      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": allowedOrigin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }

    /* --------------------------------------------
       HEALTH CHECK
       Open the Worker URL in your browser to test.
    -------------------------------------------- */

    if (request.method === "GET") {

      if (origin && origin !== allowedOrigin) {
        return json({
          success: false,
          error: "Origin not allowed."
        }, 403, allowedOrigin);
      }

      return json({
        success: true,
        message: "BISHSTIM submission Worker is running.",
        worker: "BISHSTIM Airtable Bridge",
       airtableConfigured: Boolean(env.AIRTABLE_TOKEN),
       envKeys: Object.keys(env),
      tokenLength: env.AIRTABLE_TOKEN ? String(env.AIRTABLE_TOKEN).length : 0,
      timestamp: new Date().toISOString() 
      }, 200, allowedOrigin);
    }

    /* --------------------------------------------
       CHECK WEBSITE ORIGIN
    -------------------------------------------- */

    if (origin !== allowedOrigin) {
      return json({
        success: false,
        error: "Origin not allowed.",
        details: "The website origin does not match ALLOWED_ORIGIN."
      }, 403, allowedOrigin);
    }

    /* --------------------------------------------
       ONLY ACCEPT POST
    -------------------------------------------- */

    if (request.method !== "POST") {
      return json({
        success: false,
        error: "Method not allowed."
      }, 405, allowedOrigin);
    }

    /* --------------------------------------------
       CHECK AIRTABLE TOKEN
    -------------------------------------------- */

    if (!env.AIRTABLE_TOKEN) {
      return json({
        success: false,
        error: "Airtable token is missing.",
        details: "Add AIRTABLE_TOKEN as a Cloudflare Worker secret."
      }, 500, allowedOrigin);
    }

    /* --------------------------------------------
       READ SUBMISSION
    -------------------------------------------- */

    let payload;

    try {
      payload = await request.json();
    } catch (error) {
      return json({
        success: false,
        error: "Invalid JSON payload.",
        details: "The submitted survey data could not be read."
      }, 400, allowedOrigin);
    }

    /* --------------------------------------------
       VALIDATE ANSWERS
    -------------------------------------------- */

    const answers = payload && payload.answers;

    if (
      !answers ||
      typeof answers !== "object" ||
      Array.isArray(answers)
    ) {
      return json({
        success: false,
        error: "Survey answers are missing or invalid."
      }, 400, allowedOrigin);
    }

    /* --------------------------------------------
       PREPARE AIRTABLE FIELDS
    -------------------------------------------- */

    const submittedAt = new Date().toISOString();

    const fields = {
      "Response": "BISHSTIM response " + submittedAt,
      "Submitted At": submittedAt,
      "Survey Version": "BISHSTIM Wellness Research Survey",
      "Early Access Interest": String(
        answers.early_access || ""
      )
    };

    /* --------------------------------------------
       GROUP ANSWERS INTO AIRTABLE FIELDS
    -------------------------------------------- */

    for (const [fieldName, keys] of Object.entries(GROUPS)) {

      const section = {};

      for (const key of keys) {
        if (
          Object.prototype.hasOwnProperty.call(answers, key)
        ) {
          section[key] = answers[key];
        }
      }

      fields[fieldName] = JSON.stringify(section);
    }

    /* --------------------------------------------
       SAVE COMPLETE ANSWERS
    -------------------------------------------- */

    fields["Full Answers (JSON)"] =
      JSON.stringify(answers);

    /* --------------------------------------------
       SEND TO AIRTABLE
    -------------------------------------------- */

    let airtableResponse;

    try {
      airtableResponse = await fetch(
        AIRTABLE_API_URL,
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.AIRTABLE_TOKEN}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            records: [
              {
                fields: fields
              }
            ]
          })
        }
      );

    } catch (error) {
      return json({
        success: false,
        error: "Could not connect to Airtable.",
        details: error.message || "Network connection failed."
      }, 502, allowedOrigin);
    }

    /* --------------------------------------------
       READ AIRTABLE RESPONSE
    -------------------------------------------- */

    let result;

    try {
      result = await airtableResponse.json();

    } catch (error) {
      return json({
        success: false,
        error: "Airtable returned an invalid response."
      }, 502, allowedOrigin);
    }

    /* --------------------------------------------
       HANDLE AIRTABLE ERRORS
    -------------------------------------------- */

    if (!airtableResponse.ok) {

      const airtableError = result.error;

      let details = "Unknown Airtable error.";

      if (typeof airtableError === "string") {
        details = airtableError;

      } else if (airtableError && airtableError.message) {
        details = airtableError.message;

      } else if (airtableError && airtableError.type) {
        details = airtableError.type;
      }

      return json({
        success: false,
        error: "Airtable could not save the response.",
        details: details,
        airtableStatus: airtableResponse.status
      }, 502, allowedOrigin);
    }

    /* --------------------------------------------
       CONFIRM RECORD WAS CREATED
    -------------------------------------------- */

    const record = result.records && result.records[0];

    if (!record || !record.id) {
      return json({
        success: false,
        error: "Airtable did not confirm record creation.",
        details: "No record ID was returned."
      }, 502, allowedOrigin);
    }

    /* --------------------------------------------
       SUCCESS
    -------------------------------------------- */

    return json({
      success: true,
      message: "BISHSTIM survey response saved successfully.",
      recordId: record.id,
      submittedAt: submittedAt
    }, 200, allowedOrigin);

  }
};

