# REMP Batch PDF Extractor

Full-stack batch PDF data extraction web application for **Real Estate Management Partners (REMP)** built with **React (Vite)**, **Tailwind CSS**, **Netlify Functions**, and **Supabase**.

## Features

- **Batch File Uploader (up to 1,000 PDFs):** Drag-and-drop bulk uploader with automatic chunking, bounded concurrency (`3` parallel requests, max `3` files / `3.5 MB` per request), real-time progress bar, status filters, and cancellation.
- **Configurable Extraction Profiles:** Switch between `Realtor / Stale Listing`, `Absentee Homeowner`, or a `Custom Profile`, plus add/remove custom extraction fields on the fly.
- **Serverless PDF + LLM Pipeline (`netlify/functions/parse-pdfs.js`):** Extracts raw text with `pdf-parse` and structures records using Gemini (`@google/genai` with `gemini-4-hydrogen`) or OpenAI (`gpt-4o-mini`), enforcing the strict REMP JSON schema.
- **Data Preview, Supabase Sync & CSV Fallback:** Search and filter extracted records, inspect raw JSON payloads, push records in batches to Supabase, or download a flattened CSV file.

## Local Development

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your keys:
   - `GEMINI_API_KEY` or `OPENAI_API_KEY` (for `netlify/functions/parse-pdfs.js`)
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (for Supabase sync)

3. **Create the Supabase table:**
   Run the SQL in `supabase/schema.sql` inside your Supabase project's **SQL Editor**.

4. **Run with Netlify Dev** (emulates both Vite and `/.netlify/functions/parse-pdfs`):
   ```bash
   npx netlify-cli dev
   ```

## Deployment to Netlify

1. Push this directory to a Git repository or deploy via `netlify deploy --prod`.
2. Set `GEMINI_API_KEY` (or `OPENAI_API_KEY`), `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` in **Site configuration → Environment variables**.
