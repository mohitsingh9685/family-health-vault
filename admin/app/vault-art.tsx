// Keep the engraving and the glass emblem sharp at every display density.
export function VaultArt() {
  return (
    <div className="art" aria-hidden>
      <svg viewBox="0 0 700 900" preserveAspectRatio="xMidYMid slice" className="engraving">
        <defs>
          <linearGradient id="thread" x2=".8" y2=".65">
            <stop stopColor="#edfffa" stopOpacity=".75" />
            <stop offset="1" stopColor="#6cfff1" stopOpacity=".25" />
          </linearGradient>
          <path id="wave" d="M-400 730 C160 960 20 150 430 295 S840 310 1020 -100" />
        </defs>
        <g stroke="url(#thread)" strokeWidth=".85" fill="none">
          {Array.from({ length: 65 }, (_, i) => (
            <use key={i} href="#wave" transform={`translate(0 ${i * 5 - 100}) rotate(${i * 0.5 - 17} 330 445)`} />
          ))}
        </g>
      </svg>
      <svg viewBox="0 0 500 540" className="shield" fill="none">
        <defs>
          <path id="crest" d="M231 64 Q250 53 269 64 Q335 103 403 116 Q426 120 426 144 V221 Q426 385 266 470 Q250 478 234 470 Q74 385 74 221 V144 Q74 120 97 116 Q165 103 231 64Z" />
          <linearGradient id="rim" x1=".1" x2=".91" y2=".86">
            <stop stopColor="#e5fffe" />
            <stop offset=".34" stopColor="#82ffde" />
            <stop offset=".58" stopColor="#dfffff" stopOpacity=".3" />
            <stop offset=".8" stopColor="#59eadc" />
            <stop offset="1" stopColor="#ecfffe" />
          </linearGradient>
          <linearGradient id="glass" x1=".2" x2=".8" y2="1">
            <stop stopColor="#e8fffb" stopOpacity=".75" />
            <stop offset=".32" stopColor="#52f2d1" stopOpacity=".6" />
            <stop offset=".65" stopColor="#088382" stopOpacity=".45" />
            <stop offset="1" stopColor="#023d5f" stopOpacity=".85" />
          </linearGradient>
          <linearGradient id="shine" x1=".15" x2=".9" y2=".32">
            <stop stopColor="white" stopOpacity="0" />
            <stop offset=".83" stopColor="white" stopOpacity=".4" />
            <stop offset=".84" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="porcelain" x2=".3" y2="1">
            <stop stopColor="white" />
            <stop offset="1" stopColor="#befff2" />
          </linearGradient>
          <path id="cross" d="M229 172 H271 Q282 172 282 183 V227 H326 Q337 227 337 238 V280 Q337 291 326 291 H282 V335 Q282 346 271 346 H229 Q218 346 218 335 V291 H174 Q163 291 163 280 V238 Q163 227 174 227 H218 V183 Q218 172 229 172Z" />
        </defs>
        <g stroke="url(#rim)">
          <use href="#crest" transform="translate(0 15)" fill="#024653" fillOpacity=".48" strokeWidth="2" />
          <use href="#crest" transform="translate(0 9)" fill="url(#glass)" strokeWidth="5" />
          <use href="#crest" fill="url(#glass)" strokeWidth="3" />
          <use href="#crest" transform="translate(17 18) scale(.932)" strokeOpacity=".65" strokeWidth="1.4" />
          <use href="#crest" fill="url(#shine)" />
        </g>
        <use href="#cross" transform="translate(0 8)" fill="#3ebbb2" className="cross-shadow" />
        <use href="#cross" fill="url(#porcelain)" stroke="white" strokeWidth="2.5" />
      </svg>
    </div>
  );
}
