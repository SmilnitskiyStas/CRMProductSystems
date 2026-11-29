import type { Adjustment } from '../src/shared/contracts';
import { uuid } from './security';
import { DesktopError } from './security';
import { EncryptedRecordJournal, type JournalCipher, type RecordJournal } from './encrypted-journal';
export type { JournalCipher } from './encrypted-journal';
export interface AdjustmentJournal extends RecordJournal<Adjustment> {}
export function quantity(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{1,8}([.,]\d{1,2})?$/.test(value.trim()))
    throw new DesktopError('quantity', 'Укажіть невід’ємну кількість до 99 999 999,99, не більше двох знаків після коми.');
  const [whole, fraction = ''] = value.trim().replace(',', '.').split('.');
  return `${BigInt(whole)}.${fraction.padEnd(2,'0')}`;
}
export function delta(before: string, after: string): string {
  const cents = (value: string) => BigInt(quantity(value).replace('.',''));
  const difference = cents(after)-cents(before); const absolute=difference<0n?-difference:difference;
  return `${difference<0n?'-':difference>0n?'+':''}${absolute/100n}.${String(absolute%100n).padStart(2,'0')}`;
}


export class EncryptedAdjustmentJournal extends EncryptedRecordJournal<Adjustment>{
  constructor(path:string,cipher:JournalCipher){super(path,cipher,row=>{
    if(!row||['requestId','tenantId','actorId','locationId','batchId'].some(key=>typeof (row as any)[key]!=='string'||!uuid.test((row as any)[key]))||
      !['draft','pending','conflict','posted'].includes(row.status)||typeof row.server!=='string'||typeof row.reason!=='string'||row.reason.length>500||
      quantity(row.quantity)!==row.quantity||quantity(row.expectedQuantity)!==row.expectedQuantity||row.delta!==delta(row.expectedQuantity,row.quantity))throw new Error('record');
  });}
}
