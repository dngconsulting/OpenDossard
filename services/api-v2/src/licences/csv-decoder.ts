export type DecodedCsv = { text: string; encoding: 'utf-8' | 'windows-1252' };

/**
 * Décode un CSV e-licence : UTF-8 strict, sinon Windows-1252. Ce repli n'échoue
 * jamais : l'appelant doit vérifier que le texte obtenu est bien celui attendu.
 */
export function decodeCsvBuffer(buffer: Buffer): DecodedCsv {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\u{FEFF}/u, '');
    return { text, encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(buffer), encoding: 'windows-1252' };
  }
}
