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
export function filterProducts(categoryId:string,query:string):Product[] {
 const term=query.trim().toLowerCase();
 return products.filter(p=>(!categoryId||p.categoryId===categoryId)&&(!term||[p.name,p.description,categories.find(c=>c.id===p.categoryId)?.name].join(' ').toLowerCase().includes(term)));
}
