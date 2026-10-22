export const FAVORITES_KEY='scmu-campus-favorites-v1';
// Storage may be blocked or full. Keep this session usable and tell the UI
// whether the selection will survive a reload; never promise a failed save.
export function createFavorites(validIds,storage){
 const valid=new Set(validIds);let ids=[],persistent=true;
 const clean=value=>Array.isArray(value)?[...new Set(value.filter(id=>typeof id==='string'&&valid.has(id)))]:[];
 try{ids=clean(JSON.parse(storage.getItem(FAVORITES_KEY)||'[]'));}catch{persistent=false;}
 return {
  list:()=>[...ids],has:id=>ids.includes(id),
  toggle(id){if(!valid.has(id))return {added:false,persistent};const added=!ids.includes(id);ids=added?[...ids,id]:ids.filter(x=>x!==id);
   try{storage.setItem(FAVORITES_KEY,JSON.stringify(ids));persistent=true;}catch{persistent=false;}
   return {added,persistent};
  },
  reload(){try{ids=clean(JSON.parse(storage.getItem(FAVORITES_KEY)||'[]'));persistent=true;}catch{persistent=false;}},
  get persistent(){return persistent;}
 };
}
