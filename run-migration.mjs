import { createClient } from '@supabase/supabase-js';
import fs from 'fs';

// Manually load .env
const envContent = fs.readFileSync('.env', 'utf8');
for (const line of envContent.split('\n')) {
  const match = line.match(/^([^#=]+)=(.*)$/);
  if (match) {
    process.env[match[1].trim()] = match[2].trim();
  }
}

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

console.log('Testing connection...');

// Test with a simple query
const { data, error } = await supabase.from('recall_meta').select('*').limit(1);

if (error && error.code === '42P01') {
  console.log('Tables do not exist yet - migration needed');
  console.log('\nPlease run the following SQL in your Supabase SQL Editor:');
  console.log('File: recall-migration.sql');
} else if (error) {
  console.log('Error:', error.message);
} else {
  console.log('Tables already exist!');
  console.log('Schema version:', data?.[0]?.value || 'unknown');
}
