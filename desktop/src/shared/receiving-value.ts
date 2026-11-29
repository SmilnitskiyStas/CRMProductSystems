import type { ReceiptLine } from './contracts';
export function receivingValue(items:ReceiptLine[]):string|null{
  let sum=0n;
  for(const line of items){const count=line.quantityReceived??line.quantityOrdered;if(count==='0.00')continue;if(line.pricePurchase===null)return null;sum+=BigInt(count.replace('.',''))*BigInt(line.pricePurchase.replace('.',''));}
  return `${sum/10000n}.${String(sum%10000n).padStart(4,'0')}`;
}
