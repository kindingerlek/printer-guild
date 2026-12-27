// Every icon of Lucide, with the words to find it by. Built into a file of its
// own, loaded only where a chosen icon is shown (Icon.tsx).
import nodes from 'lucide-static/icon-nodes.json';
import tags from 'lucide-static/tags.json';

// Lucide only has English words. These are for the things people switch at home.
const portuguese: Record<string, string> = {
  agua: 'water droplet',
  alarme: 'alarm siren',
  alerta: 'alert',
  aquecedor: 'heater',
  ar: 'air wind',
  aspirador: 'vacuum',
  bateria: 'battery',
  cadeado: 'lock',
  calor: 'heat flame',
  camera: 'camera',
  campainha: 'bell',
  carro: 'car',
  casa: 'house home',
  chave: 'key wrench',
  chuva: 'rain',
  computador: 'computer',
  cortina: 'blinds',
  energia: 'power energy electricity',
  estrela: 'star',
  exaustor: 'fan',
  ferramenta: 'tool wrench hammer',
  fogo: 'fire flame',
  fumaca: 'smoke',
  gelo: 'snowflake',
  gota: 'droplet',
  impressora: 'printer',
  janela: 'window',
  lampada: 'lamp lightbulb',
  ligar: 'power',
  limpar: 'clean brush',
  lixo: 'trash',
  lua: 'moon',
  luz: 'light lamp lightbulb',
  martelo: 'hammer',
  musica: 'music',
  parar: 'stop',
  pausa: 'pause',
  porta: 'door',
  raio: 'zap',
  relogio: 'clock',
  robo: 'robot bot',
  sol: 'sun',
  som: 'sound volume',
  temperatura: 'temperature thermometer',
  tomada: 'plug',
  umidade: 'humidity',
  vento: 'wind',
  ventilador: 'fan',
  ventoinha: 'fan',
};
const byEnglish = new Map<string, string[]>();
for (const [word, list] of Object.entries(portuguese))
  for (const english of list.split(' ')) byEnglish.set(english, [...(byEnglish.get(english) || []), word]);

export const icons = nodes;
export const words = Object.keys(nodes).map((name) => {
  const english = [...name.split('-'), ...(tags[name] || [])];
  return { name, text: [...english, ...english.flatMap((word) => byEnglish.get(word) || [])].join(' ') };
});
