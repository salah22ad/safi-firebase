const {onRequest}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const appId="com.hpp.safi.accounting";
const initial={
  min_version:1,
  google_play_url:"https://play.google.com/store/apps/details?id="+appId,
  uptodown_url:"https://com-hpp-accountantpro-accounting.uptodown.com/android",
  store_revision:1,
  pro_monthly_usd_cents:2999,
  admob_banner_id:"",
  admob_rewarded_id:""
};

function store(raw,play){
  try{
    const u=new URL(raw);
    if(u.protocol!=="https:"||u.username||u.password||u.port)return "";
    if(play)return u.hostname==="play.google.com"&&u.pathname==="/store/apps/details"&&
      u.searchParams.get("id")===appId?u.href:"";
    return /(^|\.)uptodown\.com$/.test(u.hostname)&&u.pathname!=="/"?u.href:"";
  }catch{return "";}
}

// This projection is public. Never spread the Firestore document into the response.
function project(d){
  if(!Number.isInteger(d.min_version)||d.min_version<1||d.min_version>2100000000)
    throw new Error("Invalid minimum version");
  const out={min_version:d.min_version,google_play_url:store(d.google_play_url,true)||initial.google_play_url,
    uptodown_url:store(d.uptodown_url,false)};
  if(Number.isSafeInteger(d.pro_monthly_usd_cents)&&d.pro_monthly_usd_cents>0&&d.pro_monthly_usd_cents<=100000000)
    out.pro_monthly_usd_cents=d.pro_monthly_usd_cents;
  for(const key of ["admob_banner_id","admob_rewarded_id"]){
    if(typeof d[key]==="string"&&/^(?:ca-app-pub-\d{16}\/\d{10})?$/.test(d[key]))out[key]=d[key];
  }
  return out;
}

async function readAndroidConfig(){
  const ref=admin.firestore().doc("appConfig/android");
  const snapshot=await ref.get();
  if(snapshot.exists){
    // Upgrade the original empty store field without overwriting concurrent console edits.
    if(snapshot.get("uptodown_url")===""&&snapshot.get("store_revision")===undefined){
      return admin.firestore().runTransaction(async tx=>{
        const current=(await tx.get(ref)).data();
        if(current.uptodown_url===""&&current.store_revision===undefined){
          current.uptodown_url=initial.uptodown_url;
          tx.update(ref,{uptodown_url:current.uptodown_url,store_revision:1});
        }
        return project(current);
      });
    }
    return project(snapshot.data());
  }
  try{
    await ref.create(initial);
    return project(initial);
  }catch(err){
    if(err.code!==6)throw err;
    return project((await ref.get()).data());
  }
}
exports.readAndroidConfig=readAndroidConfig;
exports.androidAppConfig=onRequest({maxInstances:5,timeoutSeconds:15},async(req,res)=>{
  if(req.method!=="GET")return res.status(405).end();
  try{
    const config=await readAndroidConfig();
    res.set("Cache-Control","no-store").json(config);
  }catch{
    res.status(503).end();
  }
});
