// Turns a dictated phrase («1.500.000 más 300.000») into calculator tokens.
// Numbers follow Chilean writing: dots group thousands, the comma is the
// decimal mark. Test: node scripts/test-voice-math.mts
const NUMBER_WORDS: Record<string, string> = {
  cero: '0', uno: '1', una: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5',
  seis: '6', siete: '7', ocho: '8', nueve: '9', diez: '10', once: '11', doce: '12',
  trece: '13', catorce: '14', quince: '15', veinte: '20', treinta: '30',
  cuarenta: '40', cincuenta: '50', sesenta: '60', setenta: '70', ochenta: '80', noventa: '90',
  cien: '100', cientos: '100',
};

function normalizeVoiceText(transcript: string): string {
  let text = ` ${transcript.toLowerCase().trim()} `
    .replace(/\$\s*(?=\d)/g, '')
    // 1.500.000 → 1500000 (but 1.5, 0.500 and 3.1416 keep their decimal dot)
    .replace(/(?<![\d.,])[1-9]\d{0,2}(?:\.\d{3})+(?!\d|\.\d)/g, (n) => n.replace(/\./g, ''))
    // 2,5 → 2.5
    .replace(/(\d),(?=\d)/g, '$1.')
    // The longer phrases go first: «dividido por» contains «por».
    .replace(/\bpor ciento\b/g, ' % ')
    .replace(/\bdividido por\b|\bdividido entre\b|\bdividido\b|\bentre\b/g, ' / ')
    .replace(/\bmultiplicado por\b|\bpor\b|\bveces\b/g, ' * ')
    .replace(/\bmás\b|\bmas\b|\bsumar\b/g, ' + ')
    .replace(/\bmenos\b|\brestar\b/g, ' - ')
    .replace(/\bigual a\b|\bigual\b|\bresultado\b/g, ' = ');

  for (const [word, digit] of Object.entries(NUMBER_WORDS)) {
    text = text.replace(new RegExp(`\\b${word}\\b`, 'g'), digit);
  }
  // «dos coma cinco» → 2.5
  return text.replace(/(\d)\s*\b(?:coma|punto)\b\s*(?=\d)/g, '$1.');
}

export function tokenizeVoiceTranscript(transcript: string): string[] {
  return normalizeVoiceText(transcript).match(/\d+(?:\.\d+)?|[+\-*/=%]/g) ?? [];
}

// True when the dictated phrase is a complete «number operator number…» and
// nothing else — the fast, free, local path. Leftover words, two numbers in a
// row or a malformed number go to the AI solver instead of a wrong result.
export function isPureArithmetic(transcript: string): boolean {
  const num = String.raw`\d+(?:\.\d+)?(?:\s*%)*`;
  return new RegExp(String.raw`^\s*[+\-]?\s*${num}(?:\s*[+\-*/]\s*${num})*\s*=?\s*$`).test(normalizeVoiceText(transcript));
}
