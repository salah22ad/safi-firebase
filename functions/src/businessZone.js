// Resolve the first instant of a local date, including skipped midnight and DST.
function calendar(zone){
  if(typeof zone!=="string" || zone.length>80 || !/^[A-Za-z][A-Za-z0-9_+./-]*$/.test(zone))
    throw new RangeError("Invalid business time zone");
  const fmt=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
  function dateAt(ms){
    const fields={};
    for(const part of fmt.formatToParts(ms))fields[part.type]=part.value;
    return fields.year+"-"+fields.month+"-"+fields.day;
  }
  function start(y,m,d=1){
    const utc=Date.UTC(y,m-1,d);
    const target=new Date(utc).toISOString().slice(0,10);
    let lo=utc-86400000,hi=utc+86400000;
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      if(dateAt(mid)<target)lo=mid+1;
      else hi=mid;
    }
    return lo;
  }
  return {dateAt,start};
}
module.exports={calendar};
