// Sync server (Supabase). Both values are public by design: the Project URL and the publishable ("anon") key.
// What can be read or written is limited by the database rules in supabase/setup.sql, and everything stored
// there is encrypted on the device first. Leave empty to use the app without accounts. See docs/ESITLEME.md.
window.SYNC_CONFIG = {
  url: 'https://zzuakjbeoujopixkufid.supabase.co',
  key: 'sb_publishable_PELDe7G5p0dMWKnEaYSD0w_MgyqrE3W',
};
