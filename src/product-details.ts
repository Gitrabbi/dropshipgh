import { products, type Product } from './catalogue';
export interface Variant { id:string; label:string; pricePesewas:number; color:string }
export interface ProductDetail { product:Product; optionName:string; variants:Variant[]; specifications:{label:string;value:string}[] }
const options:Record<string,{name:string;values:string[];colors?:string[]}> = {
 'wireless-headphones':{name:'Colour',values:['Black','Cream'],colors:['#26332e','#d8c8a9']},
 'portable-speaker':{name:'Colour',values:['Black','Green'],colors:['#26332e','#39765a']},
 'casual-tshirt':{name:'Size',values:['S','M','L','XL']},
 'travel-backpack':{name:'Colour',values:['Black','Olive'],colors:['#26332e','#68754c']},
 'desk-organizer':{name:'Colour',values:['White','Charcoal'],colors:['#c9c9c0','#39413e']},
 'kitchen-storage':{name:'Pack size',values:['3 pieces','5 pieces']},
 'travel-bottles':{name:'Pack size',values:['3 pieces','5 pieces']},
 'makeup-organizer':{name:'Size',values:['Small','Large']},
 'car-phone-mount':{name:'Mount style',values:['Vent','Dashboard']},
 'car-organizer':{name:'Colour',values:['Black','Grey'],colors:['#26332e','#6b7476']},
 'smart-watch':{name:'Strap colour',values:['Black','Green'],colors:['#26332e','#39765a']},
 'usb-desk-fan':{name:'Colour',values:['White','Green'],colors:['#c9c9c0','#39765a']}
};
export function getProductDetail(id:string):ProductDetail|undefined {
 const product=products.find(p=>p.id===id); if(!product)return;
 const option=options[id]||{name:'Option',values:['Standard']};
 return {product,optionName:option.name,variants:option.values.map((label,i)=>({id:id+'-'+i,label,pricePesewas:product.pricePesewas+(i>0 && ['Pack size','Size'].includes(option.name) && id!=='casual-tshirt'?2000:0),color:option.colors?.[i]||'#275c44'})),specifications:[{label:'Product type',value:product.description},{label:'Reference',value:product.id},{label:'Available configuration',value:option.values.join(', ')},{label:'Brand / model',value:'Not verified'},{label:'Materials / technical ratings',value:'Awaiting supplier specifications'},{label:'Warranty / delivery',value:'Not confirmed'}]};
}
