const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';
export function getToken(){ return localStorage.getItem('krikbuzz_token'); }
export function saveSession(data){ if(data?.token) localStorage.setItem('krikbuzz_token', data.token); if(data?.user) localStorage.setItem('krikbuzz_user', JSON.stringify(data.user)); }
export function getUser(){ try{return JSON.parse(localStorage.getItem('krikbuzz_user')||'null')}catch{return null} }
export function clearSession(){localStorage.removeItem('krikbuzz_token');localStorage.removeItem('krikbuzz_user')}
export async function api(path, options={}){
  const token=getToken(); const headers={'Content-Type':'application/json',...(options.headers||{})}; if(token) headers.Authorization=`Bearer ${token}`;
  const res=await fetch(`${API}${path}`,{...options,headers}); const data=await res.json().catch(()=>({message:'Unexpected server response'}));
  if(!res.ok) throw new Error(data.message||`Request failed (${res.status})`); return data;
}
export function socketUrl(matchId='demo',since=0){const base=import.meta.env.VITE_WS_URL||'ws://localhost:5000/ws';return `${base}?matchId=${encodeURIComponent(matchId)}&since=${since}`}
