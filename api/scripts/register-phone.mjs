import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { isHttpUrl, isServerKey } from '../../scripts/env-rules.mjs';

const args = process.argv.slice(2);
let phoneArg = '';
let emailArg = '';
for (const arg of args) {
  if (arg.startsWith('--email=')) {
    emailArg = arg.slice('--email='.length).trim();
  } else if (arg.startsWith('--phone=')) {
    phoneArg = arg.slice('--phone='.length).trim();
  } else if (!phoneArg) {
    phoneArg = arg.trim();
  } else if (!emailArg) {
    emailArg = arg.trim();
  }
}

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OWNER_STORE_SLUG } = process.env;
const slug = (OWNER_STORE_SLUG || 'parth-fashion').trim();

function fail(message) {
  console.error(message);
  process.exit(1);
}

function maskPhone(e164) {
  const digits = e164.replace(/\D/g, '').slice(-10);
  return `+91 ${digits.slice(0, 2)}••• ••${digits.slice(7)}`;
}

const normalizeDigits = value => (value ?? '').replace(/\D/g, '');

if (!/^\+91[6-9]\d{9}$/.test(phoneArg)) {
  fail('Pass a valid Indian mobile number in +91XXXXXXXXXX format (10 digits starting with 6-9).');
}
if (emailArg && !/^[^\s@]+@[^\s@]+$/.test(emailArg)) {
  fail('Pass a valid email address when linking to an existing staff user.');
}
if (!isHttpUrl(SUPABASE_URL) || !isServerKey(SUPABASE_SERVICE_ROLE_KEY)) {
  fail('Set valid SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in api/.env.');
}
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  fail('Set a valid OWNER_STORE_SLUG in api/.env.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: store, error: storeError } = await supabase
  .from('stores')
  .select('id,slug')
  .eq('slug', slug)
  .maybeSingle();

if (storeError || !store) {
  fail(`Store '${slug}' not found. Seed the store before registering staff.`);
}

async function listAllUsers() {
  const users = [];
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw error;
    users.push(...data.users);
    if (!data.nextPage || data.users.length < 100) return users;
  }
}

const allUsers = await listAllUsers();
const targetDigits = normalizeDigits(phoneArg);
const phoneOwner = allUsers.find(user => normalizeDigits(user.phone) === targetDigits);

let staffUser;
if (emailArg) {
  const emailOwner = allUsers.find(user => user.email?.toLowerCase() === emailArg.toLowerCase());
  if (!emailOwner) {
    fail('No existing Supabase Auth user found for the specified email.');
  }
  if (phoneOwner && phoneOwner.id !== emailOwner.id) {
    fail('That mobile number is already linked to a different Supabase Auth account.');
  }
  if (normalizeDigits(emailOwner.phone) === targetDigits && emailOwner.phone_confirmed_at) {
    staffUser = emailOwner;
    console.log(`PASS existing staff user already has confirmed phone ${maskPhone(phoneArg)}`);
  } else {
    const { data, error } = await supabase.auth.admin.updateUserById(emailOwner.id, {
      phone: phoneArg,
      phone_confirm: true,
    });
    if (error || !data.user) fail(error?.message || 'Could not link phone to existing staff account.');
    staffUser = data.user;
    console.log(`PASS linked confirmed phone ${maskPhone(phoneArg)} to existing staff account`);
  }
} else if (phoneOwner) {
  if (!phoneOwner.phone_confirmed_at) {
    const { data, error } = await supabase.auth.admin.updateUserById(phoneOwner.id, {
      phone: phoneArg,
      phone_confirm: true,
    });
    if (error || !data.user) fail(error?.message || 'Could not confirm existing phone account.');
    staffUser = data.user;
    console.log(`PASS confirmed existing phone user ${maskPhone(phoneArg)}`);
  } else {
    staffUser = phoneOwner;
    console.log(`PASS reused existing phone user ${maskPhone(phoneArg)}`);
  }
} else {
  const { data, error } = await supabase.auth.admin.createUser({
    phone: phoneArg,
    phone_confirm: true,
  });
  if (error || !data.user) fail(error?.message || 'Could not create confirmed phone user.');
  staffUser = data.user;
  console.log(`PASS created confirmed phone user ${maskPhone(phoneArg)}`);
}

const { error: staffError } = await supabase
  .from('store_staff')
  .upsert(
    { user_id: staffUser.id, store_id: store.id },
    { onConflict: 'user_id,store_id', ignoreDuplicates: true },
  );

if (staffError) {
  fail(staffError.message);
}

console.log(`PASS verified store_staff membership for store '${store.slug}' (${maskPhone(phoneArg)})`);
