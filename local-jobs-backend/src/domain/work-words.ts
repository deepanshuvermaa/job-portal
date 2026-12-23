/**
 * Everyday words for each kind of work (job_type), in English, Hinglish and Hindi, so a search typed or spoken as
 * "ड्राइवर की नौकरी", "chowkidar" or "delivery boy" finds driver, security and delivery jobs even when the job's title
 * says something else. Keys are the job_type values the app offers (JOB_CATEGORIES in the web app).
 */
const WORDS: Record<string, readonly string[]> = {
  delivery: ['delivery', 'delivery boy', 'rider', 'courier', 'डिलीवरी', 'डिलिवरी', 'डिलेवरी', 'राइडर', 'कूरियर', 'कोरियर'],
  driver: ['driver', 'drivar', 'chalak', 'chaalak', 'cab', 'taxi', 'ड्राइवर', 'ड्राईवर', 'ड्रायवर', 'चालक', 'टैक्सी', 'गाड़ी चालक'],
  helper: ['helper', 'sahayak', 'labour', 'labor', 'majdoor', 'mazdoor', 'हेल्पर', 'सहायक', 'मजदूर', 'मज़दूर', 'लेबर'],
  mechanic: ['mechanic', 'mistri', 'mechanik', 'मैकेनिक', 'मकैनिक', 'मिस्त्री', 'मेकेनिक'],
  electrician: ['electrician', 'wireman', 'bijli', 'इलेक्ट्रीशियन', 'इलेक्ट्रिशियन', 'बिजली', 'वायरमैन'],
  plumber: ['plumber', 'pipe fitter', 'प्लंबर', 'प्लम्बर', 'नल'],
  cook: ['cook', 'chef', 'commis', 'rasoiya', 'bawarchi', 'halwai', 'kitchen', 'कुक', 'रसोइया', 'बावर्ची', 'हलवाई', 'खाना बनाने', 'किचन'],
  waiter: ['waiter', 'steward', 'server', 'वेटर', 'सर्विस बॉय'],
  cleaner: ['cleaner', 'cleaning', 'housekeeping', 'safai', 'sweeper', 'maid', 'सफाई', 'सफ़ाई', 'क्लीनर', 'हाउसकीपिंग', 'झाड़ू'],
  security: ['security', 'guard', 'chowkidar', 'chaukidar', 'watchman', 'गार्ड', 'सिक्योरिटी', 'सुरक्षा', 'चौकीदार', 'वॉचमैन'],
  sales: ['sales', 'salesman', 'salesgirl', 'counter', 'shop boy', 'सेल्स', 'सेल्समैन', 'काउंटर', 'दुकान'],
  'factory-worker': ['factory', 'packing', 'packer', 'operator', 'machine', 'फैक्ट्री', 'फैक्टरी', 'पैकिंग', 'ऑपरेटर', 'मशीन'],
};

const normalise = (text: string) => ` ${text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()} `;

/** The kinds of work a search mentions, by whole word or phrase. Empty when it names none. */
export function workTypesIn(query: string): string[] {
  const padded = normalise(query);
  return Object.entries(WORDS)
    .filter(([, words]) => words.some(word => padded.includes(normalise(word))))
    .map(([type]) => type);
}
