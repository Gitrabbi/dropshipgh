export type SourceRegion='local'|'international'|'unconfirmed';
export type DeliverySpeed='local-standard'|'international-express'|'international-economy'|'unconfirmed';
export type Availability='unverified';
export interface SourcingProfile {region:SourceRegion; dispatchCountry:string|null; speed:DeliverySpeed; minDays:number|null; maxDays:number|null; availability:Availability; verified:false}
const local:SourcingProfile={region:'local',dispatchCountry:'Ghana',speed:'local-standard',minDays:1,maxDays:3,availability:'unverified',verified:false};
const express:SourcingProfile={region:'international',dispatchCountry:'China',speed:'international-express',minDays:7,maxDays:14,availability:'unverified',verified:false};
const economy:SourcingProfile={region:'international',dispatchCountry:'China',speed:'international-economy',minDays:21,maxDays:40,availability:'unverified',verified:false};
const unknown:SourcingProfile={region:'unconfirmed',dispatchCountry:null,speed:'unconfirmed',minDays:null,maxDays:null,availability:'unverified',verified:false};
const profiles:Record<string,SourcingProfile>={'wireless-headphones':express,'portable-speaker':local,'casual-tshirt':local,'travel-backpack':economy,'desk-organizer':local,'kitchen-storage':economy,'travel-bottles':local,'makeup-organizer':economy,'car-phone-mount':local,'car-organizer':unknown,'smart-watch':express,'usb-desk-fan':express};
export function getSourcing(id:string):SourcingProfile{return Object.hasOwn(profiles,id)?profiles[id]:unknown;}
export const regionLabels:Record<SourceRegion,string>={local:'Local sourcing',international:'International sourcing',unconfirmed:'Source unconfirmed'};
export const speedLabels:Record<DeliverySpeed,string>={'local-standard':'Local standard','international-express':'International express','international-economy':'International economy',unconfirmed:'Delivery unconfirmed'};
export function deliveryLabel(p:SourcingProfile):string{return p.minDays===null||p.maxDays===null?'Not confirmed':p.minDays+'–'+p.maxDays+' days (example)';}
