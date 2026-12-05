import { apiFetchBlob } from '@/api/client';

export async function downloadFromApi(endpoint: string, filename: string): Promise<void> {
  const blob = await apiFetchBlob(endpoint);

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Télécharge un contenu CSV déjà construit. Le BOM UTF-8 est ajouté ici pour
 * qu'Excel affiche correctement les accents.
 */
export function downloadCsv(content: string, filename: string): void {
  const bom = String.fromCharCode(0xfeff);
  const blob = new Blob([bom + content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
