import jwt from 'jsonwebtoken';
export function signToken(user){return jwt.sign({sub:user._id.toString(),role:user.role},process.env.JWT_SECRET,{expiresIn:process.env.JWT_EXPIRES_IN||'7d'});}
export async function auth(req,res,next){try{const header=req.headers.authorization||'';const token=header.startsWith('Bearer ')?header.slice(7):'';if(!token)return res.status(401).json({message:'Sign in to continue.'});const payload=jwt.verify(token,process.env.JWT_SECRET);req.auth={userId:payload.sub,role:payload.role};next()}catch{return res.status(401).json({message:'Session expired. Please sign in again.'})}}
export function adminOnly(req,res,next){if(req.auth?.role!=='admin')return res.status(403).json({message:'Admin role required.'});next()}
