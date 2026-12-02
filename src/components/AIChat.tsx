import { useState, useRef, useEffect } from 'react';
import type { Lang } from '../i18n/translations';
import { translations } from '../i18n/translations';
import Avatar3D from './Avatar3D';
// En producción el chat es una función de Vercel en el mismo dominio (api/chat.js).
// En desarrollo apunta al servidor local (npm run dev:chat).
const API_URL = import.meta.env.DEV
  ? import.meta.env.PUBLIC_CHAT_API_URL || 'http://localhost:3001/api/chat'
  : '/api/chat';

// ─── Types ────────────────────────────────────────────────────────────────────
interface Message {
  role: 'user' | 'assistant';
  content: string;
}

const responseLanguageInstructions = {
  es: 'Responde siempre en español, aunque el usuario escriba en otro idioma.',
  en: 'Always respond in English, even if the user writes in another language.',
};

function JoelAvatar({ size = 56, pulse = false }: { size?: number; pulse?: boolean }) {
  // Para el botón sticky usamos la imagen completa, para el header del chat un círculo recortado
  const isLarge = size >= 100;
  // Mouse sobre Joel o sobre Plumita: caminan los dos
  const [walking, setWalking] = useState(false);

  if (isLarge) {
    return (
      <div
        style={{ position: 'relative', width: size, height: size * 1.5 }}
        onPointerEnter={() => setWalking(true)}
        onPointerLeave={() => setWalking(false)}
      >
        {pulse && (
          <span style={{
            position: 'absolute',
            bottom: '42%',
            left: '50%',
            transform: 'translateX(-50%)',
            width: size,
            height: size,
            borderRadius: '50%',
            background: 'rgba(221,88,67,0.25)',
            animation: 'pulse-ring 2s ease-out infinite',
            zIndex: 0,
          }} />
        )}
        {/* Plumita a los pies de Joel: sentada moviendo la cola; con el mouse camina con él */}
        <div style={{ position: 'absolute', bottom: 0, right: size * 0.62, zIndex: 1 }}>
          <Avatar3D
            width={size * 0.85}
            height={size * 0.85}
            fit={1.3}
            src="/plumita-3d.glb"
            fallback={null}
            alt="Plumita"
            idle={/squat/i}
            layer={{ clip: /yaoweiba/i, bones: /^tail/ }}
            hover={/dog_walk/i}
            active={walking}
          />
        </div>
        <Avatar3D width={size} height={size * 1.5} active={walking} />
      </div>
    );
  }

  // Versión pequeña — recorta solo la cara de Plumita
  return (
    <div style={{
      width: size,
      height: size,
      borderRadius: '50%',
      overflow: 'hidden',
      background: '#161c24',
      border: '1.5px solid rgba(221,88,67,0.4)',
      flexShrink: 0,
    }}>
      <img
        src="/plumita.webp"
        alt="Plumita"
        style={{
          width: '110%',
          height: '120%',
          objectFit: 'cover',
          objectPosition: '30% 80%',
          marginLeft: '-10%',
        }}
      />
    </div>
  );

}

// ─── Typing indicator ─────────────────────────────────────────────────────────
function TypingDots() {
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center', padding: '10px 14px' }}>
      {[0, 1, 2].map(i => (
        <span key={i} style={{
          width: 7, height: 7, borderRadius: '50%',
          background: '#dd5843',
          animation: `typingBounce 1.2s ease-in-out infinite`,
          animationDelay: `${i * 0.2}s`,
          display: 'block',
        }} />
      ))}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function AIChat({ lang }: { lang: Lang }) {
  const [open, setOpen] = useState(false);
  // En celular el botón aparece recién al pasar el inicio, para no tapar los botones del hero
  const [pastHero, setPastHero] = useState(false);
  useEffect(() => {
    const onScroll = () => setPastHero(window.scrollY > 240);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

const t = translations[lang].chat;
  const welcomeMessages = [translations.es.chat.welcome, translations.en.chat.welcome];

  // Auto-scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // Focus input when chat opens
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 300);
      setMessages(prev => prev.length === 0 ? [{
          role: 'assistant',
          content: t.welcome,
        }] : prev);
    }
  }, [open, t.welcome]);

  useEffect(() => {
    setMessages(prev => {
      const isOnlyWelcomeMessage =
        prev.length === 1 &&
        prev[0].role === 'assistant' &&
        welcomeMessages.includes(prev[0].content);

      return isOnlyWelcomeMessage ? [{ ...prev[0], content: t.welcome }] : prev;
    });
  }, [t.welcome]);

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || loading) return;

    const newMessages: Message[] = [...messages, { role: 'user', content: text }];
    setMessages(newMessages);
    setInput('');
    setLoading(true);
    setError('');

    try {
      const apiMessages = newMessages.map((message, index) => {
        if (index !== newMessages.length - 1 || message.role !== 'user') return message;

        return {
          ...message,
          content: `${message.content}\n\n${responseLanguageInstructions[lang]}`,
        };
      });

      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: apiMessages, lang }),
      });

      // 502: ningún modelo disponible (límite de los planes gratis); se muestra un aviso amable
      if (response.status === 502) { setError(t.errors.busy); return; }
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);

      // La respuesta llega en partes: se muestra a medida que el modelo la escribe
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let reply = '';
      let started = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        reply += decoder.decode(value, { stream: true });
        reply = reply.split("**").join(""); // el chat es texto plano: se sacan las negritas de markdown
        if (!reply) continue;
        if (!started) {
          started = true;
          setLoading(false); // se ocultan los puntitos cuando empieza el texto
          setMessages(prev => [...prev, { role: 'assistant', content: reply }]);
        } else {
          const text = reply;
          setMessages(prev => [...prev.slice(0, -1), { role: 'assistant', content: text }]);
        }
      }
      if (!started) setMessages(prev => [...prev, { role: 'assistant', content: t.errors.noResponse }]);
    } catch (err) {
      console.error('Error del chat:', err);
      setError(t.errors.connection);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const suggestions = t.suggestions;

  return (
    <>
      {/* ── CSS injected ── */}
      <style>{`
        @keyframes pulse-ring {
          0%   { transform: scale(1);   opacity: 0.6; }
          100% { transform: scale(1.6); opacity: 0; }
        }
        @keyframes typingBounce {
          0%, 60%, 100% { transform: translateY(0); }
          30%            { transform: translateY(-6px); }
        }
        @keyframes chatSlideUp {
          from { opacity: 0; transform: translateY(20px) scale(0.95); }
          to   { opacity: 1; transform: translateY(0)   scale(1); }
        }
        @keyframes msgFadeIn {
          from { opacity: 0; transform: translateY(8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .ai-chat-scrollbar::-webkit-scrollbar { width: 4px; }
        .ai-chat-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .ai-chat-scrollbar::-webkit-scrollbar-thumb { background: #3a3850; border-radius: 4px; }
        .ai-msg-user   { animation: msgFadeIn 0.25s ease; }
        .ai-msg-bot    { animation: msgFadeIn 0.25s ease; }
        .ai-input-area { resize: none; outline: none; }
        .ai-input-area:focus { box-shadow: 0 0 0 1px rgba(221,88,67,0.4); }
        .ai-send-btn:hover:not(:disabled) { background: #e0563f !important; }
        .ai-send-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .ai-suggestion:hover { background: rgba(221,88,67,0.12) !important; border-color: rgba(221,88,67,0.5) !important; }
        .ai-toggle-btn:hover { transform: scale(1.05); }
        .ai-toggle-btn { transition: transform 0.2s ease, opacity 0.25s ease; }

.ai-toggle-btn {
  transition: transform 0.2s ease;
}

@media (max-width: 1023px) {
  .ai-toggle-btn-wrapper {
    position: fixed;
    bottom: 0;
    right: 0;
    z-index: 9000;
  }
  .ai-avatar-mobile {
    width: 90px !important;
    height: 135px !important;
  }
}

.hidden-mobile { display: block; }
.hidden-desktop { display: none; }

@media (max-width: 600px) {
  .hidden-mobile  { display: none; }
  .hidden-desktop { display: block; }

  /* El chat ocupa todo el ancho en mobile */
  /* y el avatar se superpone arriba a la derecha */
  .ai-toggle-btn { right: 12px !important; bottom: 12px !important; }
  .ai-toggle-btn.ai-hide-mobile { opacity: 0; pointer-events: none; transform: translateY(16px); }
}
      `}</style>


      {/* ── Sticky toggle button ── */}
<button
  className={`ai-toggle-btn ${!pastHero && !open ? 'ai-hide-mobile' : ''}`}
  onClick={() => setOpen(o => !o)}
  aria-label="Chat con Joel IA"
  style={{
    position: 'fixed',
    bottom: 0,
    right: 0,
    zIndex: 9000,
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    padding: 0,
    filter: open ? 'drop-shadow(0 0 14px rgba(221,88,67,0.6))' : 'drop-shadow(0 4px 12px rgba(0,0,0,0.5))',
  }}
>
  {/* Desktop: tamaño grande */}
  <div className="hidden-mobile">
    <JoelAvatar size={180} pulse={!open} />
  </div>
  {/* Mobile: tamaño reducido */}
  <div className="hidden-desktop">
    <JoelAvatar size={72} pulse={!open} />
  </div>
</button>

      {/* ── Chat window ── */}
      {open && (
        <div
    style={{
      position: 'fixed',
      bottom: window.innerWidth < 600 ? 120 : 30, // un poco más arriba en desktop para no tapar el botón
      // En desktop queda a la izquierda de Joel y Plumita para que no tapen el botón de enviar
      right: window.innerWidth < 600 ? '3vw' : Math.max(12, Math.min(290, window.innerWidth - 382)),
      width: 370,
      maxWidth: '100vw',
      height: 520,
      zIndex: 8999,
      display: 'flex',
      flexDirection: 'column',
      borderRadius: '20px 20px 0 0',  // ← en mobile sin bordes abajo
      overflow: 'hidden',
      animation: 'chatSlideUp 0.3s ease',
      background: '#161c24',
      border: '1px solid rgba(221,88,67,0.2)',
      boxShadow: '0 24px 60px rgba(0,0,0,0.6), 0 0 40px rgba(221,88,67,0.06)',
    }}
  >
          {/* Header */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
            background: 'rgba(221,88,67,0.05)',
            borderBottom: '1px solid rgba(221,88,67,0.12)',
            flexShrink: 0,
          }}>
            <JoelAvatar size={36} />
            <div style={{ flex: 1 }}>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: 'white', fontFamily: "'Zen Kaku Gothic New', sans-serif" }}>
                {t.header.title}
              </p>
              <p style={{ margin: 0, fontSize: 11, color: '#dd5843', fontFamily: "'Zen Kaku Gothic New', sans-serif" }}>
                {t.header.status}
              </p>
            </div>
            <button
              onClick={() => setOpen(false)}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                color: '#666', fontSize: 18, lineHeight: 1, padding: 4,
                borderRadius: 6,
              }}
              onMouseEnter={e => (e.currentTarget.style.color = 'white')}
              onMouseLeave={e => (e.currentTarget.style.color = '#666')}
            >
              ✕
            </button>
          </div>

          {/* Messages */}
          <div
            className="ai-chat-scrollbar"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '14px 14px 6px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            {/* Suggestion chips — only if 1 message (welcome) */}
            {messages.length === 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                {suggestions.map(s => (
                  <button
                    key={s}
                    className="ai-suggestion"
                    onClick={() => { setInput(s); inputRef.current?.focus(); }}
                    style={{
                      background: 'rgba(221,88,67,0.06)',
                      border: '1px solid rgba(221,88,67,0.25)',
                      borderRadius: 20,
                      padding: '5px 12px',
                      fontSize: 11,
                      color: '#ccc',
                      cursor: 'pointer',
                      fontFamily: "'Zen Kaku Gothic New', sans-serif",
                      transition: '0.2s',
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {messages.map((msg, i) => (
              <div
                key={i}
                className={msg.role === 'user' ? 'ai-msg-user' : 'ai-msg-bot'}
                style={{
                  display: 'flex',
                  justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
                  gap: 8,
                  alignItems: 'flex-end',
                }}
              >
                {msg.role === 'assistant' && (
                  <div style={{ flexShrink: 0, marginBottom: 2 }}>
                    <JoelAvatar size={26} />
                  </div>
                )}
                <div
                  style={{
                    maxWidth: '78%',
                    padding: '9px 13px',
                    borderRadius: msg.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                    background: msg.role === 'user'
                      ? 'linear-gradient(135deg, #dd5843, #c24a36)'
                      : 'rgba(255,255,255,0.06)',
                    color: msg.role === 'user' ? '#0d1a12' : '#e8e8f0',
                    fontSize: 13,
                    lineHeight: 1.55,
                    fontFamily: "'Zen Kaku Gothic New', sans-serif",
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    border: msg.role === 'assistant' ? '1px solid rgba(255,255,255,0.08)' : 'none',
                  }}
                >
                  {msg.content}
                </div>
              </div>
            ))}

            {loading && (
              <div className="ai-msg-bot" style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
                <JoelAvatar size={26} />
                <div style={{
                  background: 'rgba(255,255,255,0.06)',
                  borderRadius: '16px 16px 16px 4px',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}>
                  <TypingDots />
                </div>
              </div>
            )}

            {error && (
              <p style={{ color: '#ff6b6b', fontSize: 12, textAlign: 'center', fontFamily: "'Zen Kaku Gothic New', sans-serif" }}>
                {error}
              </p>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Input area */}
          <div style={{
            padding: '10px 12px',
            borderTop: '1px solid rgba(255,255,255,0.07)',
            display: 'flex',
            gap: 8,
            alignItems: 'flex-end',
            background: '#12161c',
            flexShrink: 0,
          }}>
            <textarea
              ref={inputRef}
              className="ai-input-area"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t.inputPlaceholder}
              rows={1}
              style={{
                flex: 1,
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: 12,
                padding: '9px 12px',
                color: 'white',
                fontSize: 13,
                fontFamily: "'Zen Kaku Gothic New', sans-serif",
                maxHeight: 90,
                lineHeight: 1.5,
                transition: '0.2s',
              }}
              onInput={e => {
                const el = e.currentTarget;
                el.style.height = 'auto';
                el.style.height = Math.min(el.scrollHeight, 90) + 'px';
              }}
            />
            <button
              className="ai-send-btn"
              onClick={sendMessage}
              disabled={loading || !input.trim()}
              style={{
                background: '#dd5843',
                border: 'none',
                borderRadius: 12,
                width: 38,
                height: 38,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
                transition: '0.2s',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M22 2L11 13" stroke="#0d1a12" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M22 2L15 22L11 13L2 9L22 2Z" stroke="#0d1a12" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>

          {/* Footer branding */}
          <div style={{
            textAlign: 'center',
            padding: '4px 0 8px',
            fontSize: 10,
            color: '#444',
            fontFamily: "'Zen Kaku Gothic New', sans-serif",
            background: '#12161c',
            flexShrink: 0,
          }}>
            {t.footer}
          </div>
        </div>
      )}
    </>
  );
}
