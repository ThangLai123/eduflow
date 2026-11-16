import { loadEnv } from 'vite';
const env = loadEnv('development', process.cwd(), 'VITE_');
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.log('ENV_NOT_CONFIGURED');
  process.exit(0);
}
async function probe(select) {
  try {
    const res = await fetch(url.replace(/\/$/, '') + '/rest/v1/teacher_feedback?select=' + encodeURIComponent(select) + '&limit=1', {
      headers: { apikey: key, Authorization: 'Bearer ' + key },
    });
    if (res.ok) {
      console.log(JSON.stringify({select,http:res.status,result:'TABLE_ACCESSIBLE'}));
    } else {
      const json=await res.json().catch(()=>({}));
      console.log(JSON.stringify({select,http:res.status,code:json.code,message:json.message}));
    }
  } catch (err) {
    console.log(JSON.stringify({select,error:err instanceof Error ? err.message : 'Network error'}));
  }
}
for (const field of ['id','teacher_id','teacher_name','teacher_email','education_level','category','title','content','message','status','read_at','admin_read_at','admin_response','admin_reply','admin_response_by','admin_replied_by','admin_responded_at','admin_replied_at','created_at','updated_at']) await probe(field);
