import {render,translate as t,ar} from "./view.js";
const $=id=>document.getElementById(id);
document.documentElement.lang=ar?"ar":"en";
document.documentElement.dir=ar?"rtl":"ltr";
for(const el of document.querySelectorAll("[data-t]"))el.textContent=t(el.dataset.t);
$("language").textContent=ar?"English":"العربية";
$("language").onclick=()=>location.search="?lang="+(ar?"en":"ar");
const status=key=>$("status").textContent=key?t(key):"";
status("loading");
try{
  const sdk="https://www.gstatic.com/firebasejs/11.10.0/firebase-";
  const [app,a,f,config]=await Promise.all([import(sdk+"app.js"),import(sdk+"auth.js"),
    import(sdk+"functions.js"),fetch("/__/firebase/init.json").then(r=>r.json())]);
  const client=app.initializeApp(config),auth=a.getAuth(client);
  await a.setPersistence(auth,a.browserSessionPersistence);
  const query=f.httpsCallable(f.getFunctions(client),"ownerOverview");
  let days=7,version=0,busy=false;
  async function load(){
    if(!auth.currentUser || busy)return;
    const token=++version;
    busy=true;
    status("loading");
    $("results").hidden=true;
    $("shop").textContent=t("owner");
    for(const el of $("period").querySelectorAll("button")){
      el.disabled=true;
      if(el.dataset.days)el.setAttribute("aria-pressed",Number(el.dataset.days)===days);
    }
    try{
      const {data}=await query({days});
      if(token!==version)return;
      render(data);
      $("results").hidden=false;
      status("");
    }catch(e){
      if(token===version)status(({"functions/permission-denied":"denied","functions/resource-exhausted":"limit",
        "functions/failed-precondition":"incomplete"})[e.code]||"error");
    }finally{
      if(token===version){
        busy=false;
        for(const el of $("period").querySelectorAll("button"))el.disabled=false;
      }
    }
  }
  for(const el of $("period").querySelectorAll("button"))el.onclick=()=>{
    if(!busy){days=Number(el.dataset.days)||days;load();}
  };
  async function login(action){
    status("loading");
    const buttons=$("login").querySelectorAll("button");
    buttons.forEach(b=>b.disabled=true);
    try{await action();}catch{status("authError");}
    finally{$("password").value="";buttons.forEach(b=>b.disabled=false);}
  }
  $("login").onsubmit=e=>{
    e.preventDefault();
    login(()=>a.signInWithEmailAndPassword(auth,$("email").value.trim(),$("password").value));
  };
  $("google").onclick=()=>login(()=>a.signInWithPopup(auth,new a.GoogleAuthProvider()));
  $("logout").onclick=()=>a.signOut(auth).catch(()=>status("error"));
  a.onAuthStateChanged(auth,user=>{
    version++;busy=false;
    $("panel").hidden=$("logout").hidden=!user;
    $("login").hidden=!!user;
    $("login").reset();
    $("results").hidden=true;
    for(const id of ["shop","sync","metrics","trend","staff","branches","shifts","pending","details"])$(id).replaceChildren();
    status("");
    if(user)load();
  });
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)load();});
}catch{status("error");}
