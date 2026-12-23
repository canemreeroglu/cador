/**
 * Cador'un yedi ajanı: kimlik, ekrandaki ad ve uzmanlık.
 *
 * Tek kaynak burasıdır. Rapor okuma, araç tanımları, panel ve zamanlayıcı bu
 * listeyi kullanır; yeni ajan eklerken önce buraya eklenir.
 */
export const AGENT_LIST = [
  { id: 'meslek', label: 'MÜHENDİSLİK', specialty: 'makine mühendisliği ve data center mekaniği: soğutma, HVAC, enerji, UPS, jeneratör, yangın' },
  { id: 'borsa', label: 'BORSA', specialty: 'BIST, döviz, altın, dünya piyasaları, şirket haberleri ve izlenecek fırsatlar' },
  { id: 'hakedis', label: 'HAKEDİŞ', specialty: 'keşif, birim fiyat, hakediş, kamu ihalesi ve malzeme fiyatları' },
  { id: 'teknoloji', label: 'TEKNOLOJİ', specialty: 'yapay zekâ, teknoloji ve siber güvenlik açıkları' },
  { id: 'dunya', label: 'DÜNYA', specialty: 'dünya gelişmeleri ve jeopolitik' },
  { id: 'gundem', label: 'GÜNDEM', specialty: 'Türkiye gündemi, hava, zam, vergi ve resmi duyurular' },
  { id: 'sistem', label: 'SİSTEM', specialty: 'bu bilgisayar: disk, yedekler, Outlook ve izlenen siteler' },
]

export const AGENT_IDS = AGENT_LIST.map((a) => a.id)

/** Araç açıklamaları için: "meslek (…), borsa (…)" */
export const AGENT_SUMMARY = AGENT_LIST.map((a) => `${a.id} (${a.specialty})`).join('; ')
