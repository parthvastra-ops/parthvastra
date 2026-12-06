import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { isHttpUrl, isServerKey } from '../../scripts/env-rules.mjs';

const phone = process.argv[2];
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!phone || !/^\+91[0-9]{10}$/.test(phone) || !isHttpUrl(SUPABASE_URL) || !isServerKey(SUPABASE_SERVICE_ROLE_KEY)) {
  console.error('Set the API environment and pass the owner’s number in +91 format.');
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { error } = await supabase.auth.admin.createUser({ phone });
if (error) {
  console.error(error.message);
  process.exit(1);
}
console.log('Owner phone added to Supabase Auth. Run the store seed to grant access.');
