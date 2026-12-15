import { GoogleGenAI } from '@google/genai';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';

const PROFILE_GUIDANCE = {
  'Realtor / Stale Listing': [
    'Target document context: Realtor / Stale Listing (MLS sheets, expired/withdrawn listings, broker flyers, listing agreements).',
    'target_person should be the listing agent / realtor / primary broker contact.',
    'associated_property should be the listed subject property address.',
    'professional_affiliation should capture the brokerage name (brokerage_or_entity) and their title/role (e.g., "Listing Agent", "Managing Broker").',
  ].join(' '),
  'Absentee Homeowner': [
    'Target document context: Absentee Homeowner (tax assessor records, absentee owner mailers, deed/title abstracts, LLC/trust ownership records).',
    'target_person should be the property owner / trustee / managing member.',
    'associated_property should be the subject investment/rental property address (not just a PO Box unless that is the only address).',
    'professional_affiliation should capture any owning LLC, Trust, or Corporate Entity (brokerage_or_entity) and their capacity/role (e.g., "Absentee Owner", "Trustee", "Managing Member").',
  ].join(' '),
  'Probate & Estate Filings': [
    'Target document context: Probate & Estate Filings (letters of administration, probate petitions, estate notices, death-related property transfers).',
    'target_person should be the Personal Representative, Executor, Administrator, or Estate Attorney.',
    'associated_property should be the decedent/estate real property address.',
    'professional_affiliation should capture the law firm, estate entity, or court role (e.g., "Personal Representative", "Probate Attorney").',
  ].join(' '),
  'Pre-Foreclosure / Lis Pendens': [
    'Target document context: Pre-Foreclosure / Lis Pendens (lis pendens notices, default notices, foreclosure auction sheets).',
    'target_person should be the property owner / defendant borrower.',
    'associated_property should be the distressed subject property address.',
    'professional_affiliation should capture the foreclosing lender/servicer or plaintiff law firm if listed, and role (e.g., "Defendant / Owner").',
  ].join(' '),
  'Tax Delinquent / Code Violation': [
    'Target document context: Tax Delinquent / Code Violation (tax certificate lists, municipal code enforcement liens, utility liens).',
    'target_person should be the delinquent property owner or registered agent.',
    'associated_property should be the cited/delinquent property address.',
    'professional_affiliation should capture any owning LLC/trust or citing municipality, and role (e.g., "Delinquent Owner").',
  ].join(' '),
  'Commercial / Multifamily': [
    'Target document context: Commercial / Multifamily (rent rolls, offering memorandums, T12s, commercial property tax records).',
    'target_person should be the property owner, syndicator, managing partner, or commercial broker.',
    'associated_property should be the commercial/multifamily asset address.',
    'professional_affiliation should capture the ownership entity, management company, or brokerage and their role.',
  ].join(' '),
};

function getEnv(name) {
  if (typeof Netlify !== 'undefined' && Netlify.env && typeof Netlify.env.get === 'function') {
    return Netlify.env.get(name);
  }
  return process.env[name];
}

function asString(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function guessMimeType(fileName, explicitMime) {
  if (explicitMime && explicitMime !== 'application/octet-stream') return explicitMime;
  const lower = asString(fileName).toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/pdf';
}

function buildJsonSchema(customFields = []) {
  const extractedProperties = {
    target_person: {
      type: 'object',
      additionalProperties: false,
      required: ['full_name', 'email', 'phone'],
      properties: {
        full_name: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
      },
    },
    associated_property: {
      type: 'object',
      additionalProperties: false,
      required: ['street_address', 'city', 'state', 'zip_code'],
      properties: {
        street_address: { type: 'string' },
        city: { type: 'string' },
        state: { type: 'string' },
        zip_code: { type: 'string' },
      },
    },
    professional_affiliation: {
      type: 'object',
      additionalProperties: false,
      required: ['brokerage_or_entity', 'role'],
      properties: {
        brokerage_or_entity: { type: 'string' },
        role: { type: 'string' },
      },
    },
  };

  const requiredExtracted = [
    'target_person',
    'associated_property',
    'professional_affiliation',
  ];

  if (customFields.length > 0) {
    const customProps = {};
    const customRequired = [];
    for (const field of customFields) {
      const key = asString(field.name);
      if (!key) continue;
      customProps[key] = {
        type: 'string',
        description: asString(field.description) || `Extracted value for ${key}`,
      };
      customRequired.push(key);
    }
    if (customRequired.length > 0) {
      extractedProperties.custom_fields = {
        type: 'object',
        additionalProperties: false,
        required: customRequired,
        properties: customProps,
      };
      requiredExtracted.push('custom_fields');
    }
  }

  return {
    type: 'object',
    additionalProperties: false,
    required: ['document_type', 'extracted_entities', 'meta_data'],
    properties: {
      document_type: { type: 'string' },
      extracted_entities: {
        type: 'object',
        additionalProperties: false,
        required: requiredExtracted,
        properties: extractedProperties,
      },
      meta_data: {
        type: 'object',
        additionalProperties: false,
        required: ['source_file', 'processing_timestamp', 'lead_score', 'distress_signals'],
        properties: {
          source_file: { type: 'string' },
          processing_timestamp: { type: 'string' },
          lead_score: {
            type: 'integer',
            description: 'Deal/lead motivation score from 1 to 100 based on distress signals and contact completeness.',
          },
          distress_signals: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Short snake_case tags detected (e.g. out_of_state_owner, stale_90_days, probate, pre_foreclosure, tax_delinquent, code_violation, llc_owned, high_equity).',
          },
        },
      },
    },
  };
}

function buildInstructionText({ rawText, fileName, profile, profileGuidance, customFields, isMultimodal }) {
  const guidance =
    profileGuidance ||
    PROFILE_GUIDANCE[profile] ||
    `Target document context: "${profile}". Extract the primary decision-maker/prospect as target_person, their street/service/property address as associated_property, and their company/carrier/lender/entity + role as professional_affiliation.`;

  const customSection =
    customFields.length > 0
      ? `\nAdditional custom fields to extract into extracted_entities.custom_fields:\n${customFields
          .map((f) => `- ${f.name}: ${f.description || 'Extract exact value from document'}`)
          .join('\n')}`
      : '';

  const lines = [
    'You are a precision multi-industry lead & document data extraction engine.',
    isMultimodal
      ? 'Read the attached scanned PDF or image carefully using OCR/vision and extract structured entities.'
      : 'Extract structured entities from the raw document text below, even if the layout is inconsistent, multi-column, or noisy.',
    guidance,
    customSection,
    'Rules:',
    '- Return ONLY valid JSON matching the exact schema.',
    '- Use "" (empty string) for any field not present in the document. Never invent or guess data.',
    `- Set meta_data.source_file to "${fileName}".`,
    `- Set meta_data.processing_timestamp to "${new Date().toISOString()}".`,
    '- Set meta_data.lead_score (1-100) based on urgency/distress signals and completeness of contact/property data.',
    '- Set meta_data.distress_signals to concise snake_case tags (e.g. ["out_of_state_owner", "tax_delinquent"]).',
    '- Format US states as 2-letter abbreviations when clear (e.g., "FL", "TX").',
  ];

  if (!isMultimodal && rawText) {
    lines.push('', '--- BEGIN RAW DOCUMENT TEXT ---', rawText.slice(0, 40000), '--- END RAW DOCUMENT TEXT ---');
  }

  return lines.join('\n');
}

function normalizeExtractionResult(raw, fileName, customFields = [], extractionMethod = 'text') {
  const entities = raw?.extracted_entities ?? {};
  const person = entities?.target_person ?? {};
  const property = entities?.associated_property ?? {};
  const affiliation = entities?.professional_affiliation ?? {};
  const rawMeta = raw?.meta_data ?? {};

  const parsedScore = Number(rawMeta.lead_score);
  const leadScore = Number.isFinite(parsedScore)
    ? Math.max(1, Math.min(100, Math.round(parsedScore)))
    : 50;

  const distressSignals = Array.isArray(rawMeta.distress_signals)
    ? rawMeta.distress_signals.map((s) => asString(s)).filter(Boolean)
    : [];

  const normalized = {
    document_type: asString(raw?.document_type) || 'Unknown Document',
    extracted_entities: {
      target_person: {
        full_name: asString(person.full_name),
        email: asString(person.email),
        phone: asString(person.phone),
      },
      associated_property: {
        street_address: asString(property.street_address),
        city: asString(property.city),
        state: asString(property.state),
        zip_code: asString(property.zip_code),
      },
      professional_affiliation: {
        brokerage_or_entity: asString(affiliation.brokerage_or_entity),
        role: asString(affiliation.role),
      },
    },
    meta_data: {
      source_file: fileName,
      processing_timestamp: new Date().toISOString(),
      lead_score: leadScore,
      distress_signals: distressSignals,
      extraction_method: extractionMethod,
    },
  };

  if (customFields.length > 0) {
    const customOut = {};
    const rawCustom = entities?.custom_fields ?? {};
    for (const field of customFields) {
      const key = asString(field.name);
      if (key) {
        customOut[key] = asString(rawCustom[key]);
      }
    }
    normalized.extracted_entities.custom_fields = customOut;
  }

  return normalized;
}

function parseJsonSafely(text) {
  const cleaned = String(text ?? '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '');
  return JSON.parse(cleaned);
}

async function extractWithGemini({ prompt, schema, apiKey, mediaPart }) {
  const ai = new GoogleGenAI({ apiKey });
  const input = mediaPart
    ? [
        { type: 'text', text: prompt },
        mediaPart,
      ]
    : prompt;

  const model = getEnv('GEMINI_MODEL') || 'gemini-3.5-flash-lite';

  const interaction = await Promise.race([
    ai.interactions.create({
      model,
      input,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    }),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Gemini request timed out after 18s (model: ${model})`)), 18000)
    ),
  ]);

  const text = interaction.output_text;
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }
  return parseJsonSafely(text);
}

async function extractWithOpenAI({ prompt, schema, apiKey }) {
  const model = getEnv('OPENAI_MODEL') || 'gpt-4o-mini';
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: 'You extract structured real-estate data from document text into strict JSON.',
        },
        { role: 'user', content: prompt },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'remp_pdf_extraction',
          strict: true,
          schema,
        },
      },
    }),
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`OpenAI API error (${response.status}): ${errBody}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('OpenAI returned an empty response.');
  }
  return parseJsonSafely(content);
}

async function runLlmExtraction({ rawText, fileName, profile, profileGuidance, customFields, mediaPart, extractionMethod }) {
  const geminiKey = getEnv('GEMINI_API_KEY');
  const openaiKey = getEnv('OPENAI_API_KEY');
  const preferred = (getEnv('LLM_PROVIDER') || '').toLowerCase();

  const schema = buildJsonSchema(customFields);
  const prompt = buildInstructionText({
    rawText,
    fileName,
    profile,
    profileGuidance,
    customFields,
    isMultimodal: Boolean(mediaPart),
  });

  let rawResult;
  if (mediaPart) {
    if (!geminiKey) {
      throw new Error('GEMINI_API_KEY is required for scanned PDF / image Vision OCR extraction.');
    }
    rawResult = await extractWithGemini({ prompt, schema, apiKey: geminiKey, mediaPart });
  } else if (preferred === 'openai' && openaiKey) {
    rawResult = await extractWithOpenAI({ prompt, schema, apiKey: openaiKey });
  } else if (preferred === 'gemini' && geminiKey) {
    rawResult = await extractWithGemini({ prompt, schema, apiKey: geminiKey });
  } else if (geminiKey) {
    rawResult = await extractWithGemini({ prompt, schema, apiKey: geminiKey });
  } else if (openaiKey) {
    rawResult = await extractWithOpenAI({ prompt, schema, apiKey: openaiKey });
  } else {
    throw new Error(
      'Missing LLM API key. Set GEMINI_API_KEY or OPENAI_API_KEY in Netlify environment variables.'
    );
  }

  return normalizeExtractionResult(rawResult, fileName, customFields, extractionMethod);
}

async function parseIncomingRequest(req) {
  const contentType = req.headers.get('content-type') || '';

  if (contentType.includes('multipart/form-data')) {
    const formData = await req.formData();
    const profile = asString(formData.get('profile')) || 'Realtor / Stale Listing';
    const profileGuidance = asString(formData.get('profileGuidance'));
    const customFieldsRaw = formData.get('customFields');
    let customFields = [];
    if (customFieldsRaw) {
      try {
        const parsed = JSON.parse(String(customFieldsRaw));
        if (Array.isArray(parsed)) customFields = parsed;
      } catch {
        customFields = [];
      }
    }

    const uploaded = formData.getAll('files');
    const files = [];
    for (const item of uploaded) {
      if (item && typeof item.arrayBuffer === 'function') {
        const arrayBuf = await item.arrayBuffer();
        files.push({
          name: item.name || 'document.pdf',
          mimeType: guessMimeType(item.name, item.type),
          buffer: Buffer.from(arrayBuf),
        });
      }
    }
    return { files, rawTextInput: null, profile, profileGuidance, customFields };
  }

  const body = await req.json();
  const profile = asString(body?.profile) || 'Realtor / Stale Listing';
  const profileGuidance = asString(body?.profileGuidance);
  const customFields = Array.isArray(body?.customFields) ? body.customFields : [];

  if (body?.rawText) {
    return {
      files: [],
      rawTextInput: {
        name: asString(body?.sourceName) || 'Pasted Lead Text',
        text: asString(body.rawText),
      },
      profile,
      profileGuidance,
      customFields,
    };
  }

  const rawFiles = Array.isArray(body?.files) ? body.files : [];
  const files = rawFiles.map((f) => {
    const base64 = asString(f.contentBase64).replace(/^data:[^;]+;base64,/i, '');
    const name = asString(f.name) || 'document.pdf';
    return {
      name,
      mimeType: guessMimeType(name, f.mimeType),
      buffer: Buffer.from(base64, 'base64'),
    };
  });

  return { files, rawTextInput: null, profile, profileGuidance, customFields };
}

async function requireStaffSession(req) {
  const url = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL');
  const anon = getEnv('SUPABASE_ANON_KEY') || getEnv('VITE_SUPABASE_ANON_KEY');
  const auth = req.headers.get('authorization') || '';
  if (!url || !anon || !/^Bearer\s+\S+/i.test(auth)) return false;
  const res = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, {
    headers: { apikey: anon, Authorization: auth },
  });
  if (!res.ok) return false;
  const user = await res.json().catch(() => null);
  if (!user?.id) return false;
  // Confirm the signed-in user is active REMP staff (RLS on staff lets users read their own row)
  const staffRes = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/is_active_staff`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' },
    body: '{}',
  });
  return staffRes.ok && (await staffRes.json().catch(() => false)) === true;
}

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json(
      { error: 'Method not allowed. Use POST with multipart/form-data or JSON.' },
      { status: 405 }
    );
  }

  if (!(await requireStaffSession(req))) {
    return Response.json({ error: 'Sign in to the REMP Command Center to extract documents.' }, { status: 401 });
  }

  try {
    const { files, rawTextInput, profile, profileGuidance, customFields } = await parseIncomingRequest(req);

    if ((!files || files.length === 0) && !rawTextInput) {
      return Response.json(
        { error: 'No files or rawText provided in request.' },
        { status: 400 }
      );
    }

    const results = [];
    const errors = [];

    if (rawTextInput) {
      const structured = await runLlmExtraction({
        rawText: rawTextInput.text,
        fileName: rawTextInput.name,
        profile,
        profileGuidance,
        customFields,
        extractionMethod: 'pasted_text',
      });
      results.push(structured);
    }

    for (const file of files) {
      try {
        const isImage = file.mimeType.startsWith('image/');

        if (isImage) {
          const structured = await runLlmExtraction({
            rawText: '',
            fileName: file.name,
            profile,
            profileGuidance,
            customFields,
            mediaPart: {
              type: 'image',
              data: file.buffer.toString('base64'),
              mime_type: file.mimeType,
            },
            extractionMethod: 'vision_image',
          });
          results.push(structured);
          continue;
        }

        const parsedPdf = await pdfParse(file.buffer);
        const rawText = asString(parsedPdf?.text);

        // Scanned PDF fallback: use Gemini Vision OCR when pdf-parse finds little/no text
        if (rawText.length < 40) {
          const structured = await runLlmExtraction({
            rawText: '',
            fileName: file.name,
            profile,
            profileGuidance,
            customFields,
            mediaPart: {
              type: 'document',
              data: file.buffer.toString('base64'),
              mime_type: 'application/pdf',
            },
            extractionMethod: 'vision_ocr_pdf',
          });
          results.push(structured);
          continue;
        }

        const structured = await runLlmExtraction({
          rawText,
          fileName: file.name,
          profile,
          profileGuidance,
          customFields,
          extractionMethod: 'pdf_text',
        });
        results.push(structured);
      } catch (fileErr) {
        errors.push({
          source_file: file.name,
          error: fileErr instanceof Error ? fileErr.message : String(fileErr),
        });
      }
    }

    return Response.json({
      profile,
      processed: results.length,
      failed: errors.length,
      results,
      errors,
    });
  } catch (err) {
    return Response.json(
      {
        error: err instanceof Error ? err.message : 'Unexpected server error while parsing documents.',
      },
      { status: 500 }
    );
  }
};
