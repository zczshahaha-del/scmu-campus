// Evidence is deliberately separate from drawing coordinates. The university
// panorama confirms these visible halls; locations/approaches are interpretations
// on its schematic map, not surveyed coordinates or promises of current access.
const panorama = {title:'学校官方校园全景',url:'https://wfw.scuec.edu.cn/xyvr/',date:'全景场景元数据更新于 2023-10-31'};
export const entranceEvidence = {
 'teach-10': {
  status:'observed', text:'架空门厅 · 官方实景可辨', name:'临 8 号楼一侧的架空门厅', short:'10号楼 · 架空门厅',
  point:[1317,767], approach:[[1306,735],[1306,767],[1317,767]], roadId:'tengfei',
  instruction:'由腾飞路转入 8、10 号楼之间的通道，朝 10 号楼底层架空门厅走；用照片核对柱廊和门牌。',
  evidence:'官方“10号楼”地面全景可见底层架空门厅和铺装通道；与高空全景、8号楼相对位置及校园图交叉对照。入口落点与通道走向为示意整理。',
  sources:[{...panorama,scene:'10号楼（场景 8894570）及高空全景（8894605）'}],
  photo:'./assets/teach-10-reference.jpg',photoAlt:'学校官方全景中的10号楼底层架空门厅',
  photoUrl:'https://wfw.scuec.edu.cn/xyvr/assets/resource/prod/b51if9b2281/83120wfOyus/67154584/imgs/thumb.jpg',
  checked:'2026-10-23',availability:'当前开放情况与门禁未核实；到门厅后按楼内指引找教室。'
 },
 'teach-15': {
  status:'observed', text:'蓝色雨棚门厅 · 官方实景可辨', name:'朝奋进路广场的蓝色雨棚门厅', short:'15号楼 · 雨棚门厅',
  point:[1461,748], approach:[[1412,748],[1430,748],[1461,748]], roadId:'fenjin',
  instruction:'从奋进路进入 15 号楼前广场，朝蓝色雨棚下的门厅走。不要绕到集美路一侧。',
  evidence:'官方“15号楼”广场视角可见蓝色雨棚、门厅和连续铺装广场；与高空全景及校园图中的奋进路、13号楼、10号楼关系交叉对照。落点为示意定位。',
  sources:[{...panorama,scene:'15号楼广场（场景 8894577）、地面门厅（8894573）及高空全景（8894605）'}],
  photo:'./assets/entrance-15.jpg',photoAlt:'15号楼蓝色雨棚门厅及前方铺装广场，来自学校官方全景',
  photoUrl:'https://wfw.scuec.edu.cn/xyvr/assets/resource/prod/b51if9b2281/83120wfOyus/67154577/imgs/thumb.jpg',
  checked:'2026-10-23',availability:'当前开放情况与门禁未核实；考试期间可能有临时入口安排。'
 },
 'teach-11': {
  status:'side-confirmed',text:'北侧步梯入口 · 方向已核实',name:'北侧步梯入口',short:'11号楼 · 北侧附近',
  // This is an approach point ON a traced road, not a door coordinate.
  nearby:[1344,686],roadId:'yunpeng',
  instruction:'到云翔路靠 11 号楼北侧的路段后，沿楼的北侧寻找步梯入口。校方资料提到红色智能售货机，可作现场辨认线索。',
  evidence:'2026年5月8日校方新闻明确写明11号教学楼北侧步梯入口及红色智能售货机参照。文字没有提供精确门位或连接通道，因此本页只引导到北侧附近道路。',
  sources:[{title:'校方新闻：11号教学楼北侧步梯入口位置说明',url:'https://www.scuec.edu.cn/xww/info/1002/16092.htm',date:'2026-05-08',scene:'正文末段的地点说明'}],
  checked:'2026-10-23',availability:'精确门位、售货机现状和当前通行情况待现场核对；有步梯，不作为无障碍路线。'
 }
};

export function hasObservedEntrance(place){
 const e=place.entry;
 return e?.status==='observed' && Array.isArray(e.point) && e.approach?.length>=2;
}
