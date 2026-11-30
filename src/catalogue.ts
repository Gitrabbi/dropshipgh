import { getSourcing, type SourceRegion, type DeliverySpeed } from './sourcing';
export interface Category { id:string; name:string; icon:string; description:string }
export interface Product { id:string; name:string; categoryId:string; description:string; pricePesewas:number; status:'demo'; }
export const categories:Category[] = [
  {
    "id": "electronics",
    "name": "Electronics",
    "icon": "headphones",
    "description": "Audio, phones & accessories"
  },
  {
    "id": "fashion",
    "name": "Fashion",
    "icon": "shirt",
    "description": "Clothing, shoes & style"
  },
  {
    "id": "home",
    "name": "Home & Living",
    "icon": "home",
    "description": "Everyday essentials"
  },
  {
    "id": "beauty",
    "name": "Beauty",
    "icon": "beauty",
    "description": "Personal care & beauty"
  },
  {
    "id": "automotive",
    "name": "Automotive",
    "icon": "car",
    "description": "Car care & accessories"
  },
  {
    "id": "gadgets",
    "name": "Smart Gadgets",
    "icon": "watch",
    "description": "Connected everyday devices"
  }
];
export const products:Product[] = [
  {
    "id": "wireless-headphones",
    "name": "Wireless headphones",
    "categoryId": "electronics",
    "description": "Over-ear audio accessory",
    "pricePesewas": 25000,
    "status": "demo"
  },
  {
    "id": "portable-speaker",
    "name": "Portable Bluetooth speaker",
    "categoryId": "electronics",
    "description": "Compact audio accessory",
    "pricePesewas": 18000,
    "status": "demo"
  },
  {
    "id": "casual-tshirt",
    "name": "Casual T-shirt",
    "categoryId": "fashion",
    "description": "Everyday casual clothing",
    "pricePesewas": 8500,
    "status": "demo"
  },
  {
    "id": "travel-backpack",
    "name": "Travel backpack",
    "categoryId": "fashion",
    "description": "Everyday travel accessory",
    "pricePesewas": 16000,
    "status": "demo"
  },
  {
    "id": "desk-organizer",
    "name": "Desk organizer",
    "categoryId": "home",
    "description": "Workspace storage accessory",
    "pricePesewas": 6500,
    "status": "demo"
  },
  {
    "id": "kitchen-storage",
    "name": "Kitchen storage set",
    "categoryId": "home",
    "description": "Household organization accessory",
    "pricePesewas": 12000,
    "status": "demo"
  },
  {
    "id": "travel-bottles",
    "name": "Travel bottle set",
    "categoryId": "beauty",
    "description": "Reusable personal care containers",
    "pricePesewas": 4500,
    "status": "demo"
  },
  {
    "id": "makeup-organizer",
    "name": "Cosmetic organizer",
    "categoryId": "beauty",
    "description": "Personal care storage accessory",
    "pricePesewas": 9500,
    "status": "demo"
  },
  {
    "id": "car-phone-mount",
    "name": "Car phone mount",
    "categoryId": "automotive",
    "description": "Vehicle phone accessory",
    "pricePesewas": 7000,
    "status": "demo"
  },
  {
    "id": "car-organizer",
    "name": "Car seat organizer",
    "categoryId": "automotive",
    "description": "Vehicle storage accessory",
    "pricePesewas": 11000,
    "status": "demo"
  },
  {
    "id": "smart-watch",
    "name": "Smart watch",
    "categoryId": "gadgets",
    "description": "Wearable device concept",
    "pricePesewas": 22000,
    "status": "demo"
  },
  {
    "id": "usb-desk-fan",
    "name": "USB desk fan",
    "categoryId": "gadgets",
    "description": "Compact desk accessory",
    "pricePesewas": 10500,
    "status": "demo"
  }
];
export function formatPrice(pesewas:number):string {return new Intl.NumberFormat('en-GH',{style:'currency',currency:'GHS',currencyDisplay:'symbol'}).format(pesewas/100);}
export type SortOrder='relevance'|'price-asc'|'price-desc'|'name-asc'|'name-desc';
export interface SearchOptions { minPesewas?:number; maxPesewas?:number; sort?:SortOrder; region?:SourceRegion; speed?:DeliverySpeed }
function normalize(s:string){return s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
export function filterProducts(categoryId:string,query:string,options:SearchOptions={}):Product[] {
 const terms=normalize(query).split(' ').filter(Boolean);
 const rows=products.filter(p=>{
  const category=categories.find(c=>c.id===p.categoryId);
  const haystack=normalize([p.name,p.id,p.description,category?.name,category?.description].join(' '));
  const sourcing=getSourcing(p.id);
  return (!options.region||sourcing.region===options.region)&&(!options.speed||sourcing.speed===options.speed)&&(!categoryId||p.categoryId===categoryId)&&terms.every(t=>haystack.includes(t))&&(options.minPesewas===undefined||p.pricePesewas>=options.minPesewas)&&(options.maxPesewas===undefined||p.pricePesewas<=options.maxPesewas);
 });
 const score=(p:Product)=>terms.reduce((n,t)=>n+(normalize(p.name).includes(t)?3:1),0);
 return rows.sort((a,b)=>{switch(options.sort){case 'price-asc':return a.pricePesewas-b.pricePesewas;case 'price-desc':return b.pricePesewas-a.pricePesewas;case 'name-asc':return a.name.localeCompare(b.name);case 'name-desc':return b.name.localeCompare(a.name);default:return score(b)-score(a);}});
}
export function parseBudget(value:string):number|undefined {
 if(!value.trim())return undefined;
 const number=Number(value);
 return Number.isFinite(number)&&number>=0&&Number.isSafeInteger(Math.round(number*100))?Math.round(number*100):undefined;
}
