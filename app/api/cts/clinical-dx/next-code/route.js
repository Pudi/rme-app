import { authed, json } from '@/lib/http';
import { nextClinicalCode } from '@/lib/clinical';

// Usulan kode untuk diagnosa klinis baru (boleh diubah pengguna)
export const GET = authed(async () => json({ kode: await nextClinicalCode() }), 'master.cts.icd10.clinical_dx');
