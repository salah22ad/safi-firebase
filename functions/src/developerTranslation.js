// Public developer announcements only. Never pass employee or tenant data here.
const languages = Object.freeze(["ar",
  'en', 'az', 'bg', 'bn', 'cs', 'da', 'de', 'el', 'es', 'fa',
  'fi', 'fil', 'fr', 'hi', 'hu', 'id', 'it', 'iw', 'ja', 'ko',
  'ms', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sv', 'sw',
  'th', 'tr', 'uk', 'ur', 'vi', 'zh'
]);

async function translateDeveloperMessage({title,message,btnText=""}, lang, {
  cloud, allowGtx=false, request=globalThis.fetch
}={}) {
  if (!languages.includes(lang)) throw new RangeError("Unsupported language");
  const original=[title,message,btnText];
  const pack=([title,message,btnText])=>({title,message,btnText,topic:"global_"+lang});
  if (lang==="ar") return pack(original);
  const target=({zh:"zh-CN",iw:"he",fil:"tl"})[lang] || lang;
  if (cloud) {
    try {
      const [values]=await cloud.translate(original,{from:"ar",to:target,format:"text"});
      if (Array.isArray(values) && values.length===3)
        return pack(original.map((value,i)=>values[i] || value));
    } catch { /* optional fallback below */ }
  }
  if (!allowGtx) return pack(original);
  return pack(await Promise.all(original.map(async value=>{
    if (!value) return value;
    try {
      const params=new URLSearchParams({client:"gtx",sl:"ar",tl:target,dt:"t",q:value});
      const response=await request("https://translate.googleapis.com/translate_a/single?"+params,
        {signal:AbortSignal.timeout(5000)});
      if (!response.ok) return value;
      const [segments]=await response.json();
      return segments.map(s=>s?.[0] || "").join("").trim() || value;
    } catch { return value; }
  })));
}
module.exports={languages,translateDeveloperMessage};
