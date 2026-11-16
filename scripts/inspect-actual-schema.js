import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function loadEnv() {
  const envFiles = ['.env.local', '.env'];
  const env = {};
  for (const file of envFiles) {
    const fullPath = path.join(rootDir, file);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, 'utf8');
      for (const line of content.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) {
          const key = trimmed.slice(0, eqIdx).trim();
          let val = trimmed.slice(eqIdx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (!env[key]) env[key] = val;
        }
      }
    }
  }
  return env;
}

async function inspectSchema() {
  const env = loadEnv();
  const url = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;

  console.log('Connecting to:', url);
  const supabase = createClient(url, anonKey);

  const tablesToInspect = [
    'profiles',
    'teacher_classes',
    'class_students',
    'question_bank',
    'published_exams',
    'practice_exams',
    'exam_sets',
    'exams'
  ];

  for (const table of tablesToInspect) {
    console.log(`\n----------------- TABLE: public.${table} -----------------`);
    try {
      const { data, error } = await supabase.from(table).select('*').limit(3);
      if (error) {
        console.log(`Error querying ${table}:`, error.message, `(code: ${error.code})`);
      } else {
        console.log(`Query successful! Count returned: ${data.length}`);
        if (data.length > 0) {
          console.log(`Columns found from record:`, Object.keys(data[0]));
          console.log(`Sample record 1:`, JSON.stringify(data[0], null, 2));
        } else {
          console.log(`Table exists but has 0 records or RLS blocked rows for anon.`);
        }
      }
    } catch (err) {
      console.log(`Exception for ${table}:`, err.message);
    }
  }
}

inspectSchema().catch(console.error);
