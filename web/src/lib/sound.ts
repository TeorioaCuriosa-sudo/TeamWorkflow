// O som dos avisos: um toque curto criado aqui mesmo (sem ficheiros de áudio).
// Só toca com a plataforma aberta; com ela fechada, o som da janelinha é o do próprio sistema.
// A escolha de ligar ou desligar fica guardada neste dispositivo.

import { pushEnabledHere } from './push';

const KEY = 'tw.sound';
const MIN_GAP_MS = 1500; // vários avisos seguidos tocam uma só vez

let ctx: AudioContext | null = null;
let lastAt = 0;
let armed = false;

export const soundPref = {
  /** Por defeito está ligado. */
  get: (): boolean => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } },
  set: (on: boolean): void => {
    try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '0'); } catch { /* sem armazenamento */ }
  },
};

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try { ctx = new Ctor(); } catch { return null; }
  return ctx;
}

/** Os browsers só deixam tocar depois de a pessoa mexer uma vez na página: prepara o áudio nesse primeiro toque. */
export function armSound(): void {
  if (armed) return;
  armed = true;
  const events = ['pointerdown', 'keydown', 'touchend'] as const;
  const unlock = () => {
    const c = audio();
    if (!c) return;
    void c.resume().then(() => {
      if (c.state === 'running') events.forEach((e) => window.removeEventListener(e, unlock));
    }).catch(() => { /* tenta no próximo toque */ });
  };
  events.forEach((e) => window.addEventListener(e, unlock, { passive: true }));
}

function note(c: AudioContext, freq: number, at: number): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.16, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
  osc.connect(gain).connect(c.destination);
  osc.start(at);
  osc.stop(at + 0.55);
}

/** Toca o toque. `force` ignora o interruptor e o intervalo (é o botão "Ouvir"). Devolve se tocou. */
export function chime(force = false): boolean {
  if (!force) {
    if (!soundPref.get()) return false;
    if (Date.now() - lastAt < MIN_GAP_MS) return false;
  }
  const c = audio();
  if (!c) return false;
  if (c.state !== 'running') {
    // Sem toque prévio na página o browser não deixa tocar; fica pronto para o próximo.
    void c.resume().catch(() => { /* sem permissão ainda */ });
    return false;
  }
  lastAt = Date.now();
  const t0 = c.currentTime + 0.02;
  note(c, 783.99, t0); // sol
  note(c, 1046.5, t0 + 0.16); // dó, mais agudo
  return true;
}

/** Chegou um aviso novo. Com a página escondida e as notificações do sistema ativas, é o sistema que toca. */
export function chimeForNotice(): void {
  if (document.hidden && pushEnabledHere()) return;
  chime();
}
