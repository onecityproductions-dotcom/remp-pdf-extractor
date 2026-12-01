function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportRecordsToCsv(records, customFieldNames = []) {
  if (!Array.isArray(records) || records.length === 0) return;

  const detectedCustomKeys = new Set(customFieldNames);
  for (const record of records) {
    const customObj = record.extracted_entities?.custom_fields;
    if (customObj && typeof customObj === 'object') {
      for (const key of Object.keys(customObj)) {
        detectedCustomKeys.add(key);
      }
    }
  }
  const customKeys = Array.from(detectedCustomKeys);

  const headers = [
    'document_type',
    'lead_score',
    'distress_signals',
    'full_name',
    'email',
    'phone',
    'street_address',
    'city',
    'state',
    'zip_code',
    'brokerage_or_entity',
    'role',
    ...customKeys,
    'source_file',
    'processing_timestamp',
  ];

  const rows = records.map((record) => {
    const person = record.extracted_entities?.target_person ?? {};
    const property = record.extracted_entities?.associated_property ?? {};
    const affiliation = record.extracted_entities?.professional_affiliation ?? {};
    const customObj = record.extracted_entities?.custom_fields ?? {};
    const meta = record.meta_data ?? {};

    const cells = [
      record.document_type ?? '',
      meta.lead_score ?? '',
      Array.isArray(meta.distress_signals) ? meta.distress_signals.join('; ') : '',
      person.full_name ?? '',
      person.email ?? '',
      person.phone ?? '',
      property.street_address ?? '',
      property.city ?? '',
      property.state ?? '',
      property.zip_code ?? '',
      affiliation.brokerage_or_entity ?? '',
      affiliation.role ?? '',
      ...customKeys.map((key) => customObj[key] ?? ''),
      meta.source_file ?? '',
      meta.processing_timestamp ?? '',
    ];

    return cells.map(escapeCsvCell).join(',');
  });

  const csvContent = [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const dateStamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `remp-extracted-records-${dateStamp}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
