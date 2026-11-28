import type { ReactNode } from 'react'
import { topGear, type BuddyKind, type Gear, type Mood } from './buddyLogic'

/**
 * A buddy (2026-11-28, the owner: "add some animated characters"): one of six characters of our own drawing — Hexi
 * the hexagon in the organisation's colour, Pip the sprout, Miu the cat, Ember the flame, Nimbo the cloud and Bolt the
 * robot — on one rig: a body, two arms, two feet and a face whose eyes and mouth follow the mood (asleep, ready, busy,
 * proud, a party). The week's leader wears a crown, and a character wears the outfit its person's level unlocked (a
 * bow tie, a cap, shades, headphones, a top hat, a cape). Everything that moves is theme/time.css's `time-buddy-*`
 * (the frame stops it for a device that asked for less motion, and each rests in its pose). Decoration only: what a
 * mood means is said in words beside it.
 */

/**
 * Where things sit on each character: how far down its face is, where a crown rests, where a hat rests and how big a
 * hat it takes (a cat's sits between its ears), how far out its ears are, and the height headphones must clear (a
 * head's top, a robot's lamp, the neck of a flame).
 */
const RIG: Record<BuddyKind, { face: number; crown: number; hat: { y: number; s: number }; ear: number; top: number }> = {
  hexi: { face: 0, crown: 0, hat: { y: 4, s: 0.96 }, ear: 33.5, top: 25 },
  pip: { face: 0, crown: -1, hat: { y: -1, s: 1 }, ear: 37.5, top: 24.5 },
  miu: { face: 3, crown: 6, hat: { y: 1.5, s: 0.62 }, ear: 35.5, top: 31 },
  ember: { face: 5, crown: 1, hat: { y: 2.5, s: 0.94 }, ear: 35.5, top: 30 },
  nimbo: { face: 4, crown: 0, hat: { y: 2.5, s: 1 }, ear: 37.5, top: 24 },
  bolt: { face: 3, crown: 8, hat: { y: 2, s: 1 }, ear: 33.5, top: 27 },
}

/**
 * What stands behind the body: an antenna, a sprout, ears and a tail, a lamp — and a cape. A crown or a hat takes the
 * place of what sits on top (`bare`).
 */
function back(kind: BuddyKind, bare: boolean, gear: Gear | null): ReactNode {
  // A cape caught by the wind: from the shoulders out to one side, its hem in waves.
  const cape = gear === 'cape' && (
    <g data-gear="cape" className="time-gear-flow">
      <path className="time-gear-cape" d="M46 41 C 30 43 13 57 5 81 q-2.5 8 1.5 14.5 q9 -6 15.5 1.5 q7.5 -7.5 16 -0.5 L 76 64 V 41 Z" />
      <path className="time-gear-fold" d="M30 55 Q20 70 17.5 88 M40 54 Q33 72 33.5 90" />
    </g>
  )
  if (kind === 'hexi') {
    return (
      <>
        {cape}
        {!bare && (
          <g className="time-buddy-sway">
            <line className="time-buddy-stalk" x1="60" y1="28" x2="60" y2="13" />
            <circle className="time-buddy-bulb" cx="60" cy="10.5" r="5" />
          </g>
        )}
      </>
    )
  }
  if (kind === 'pip') {
    return (
      <>
        {cape}
        {!bare && (
          <g className="time-buddy-sway">
            <path className="time-buddy-stalk" d="M60 28 q-1.5 -8 1.5 -15" />
            <path className="time-buddy-leaf" d="M61.5 13.5 q10 -10 19 -3.5 q-7.5 10 -19 3.5z" />
            <path className="time-buddy-leaf" d="M60.5 17 q-8.5 -7.5 -15.5 -1.5 q6.5 7.5 15.5 1.5z" />
          </g>
        )}
      </>
    )
  }
  if (kind === 'miu') {
    return (
      <>
        {cape}
        <path className="time-buddy-limb time-buddy-tail" d="M90 90 q17 0 15 -19" />
        <polygon className="time-buddy-skin time-buddy-chunky-sm" points="34,43 37,20 55,34" />
        <polygon className="time-buddy-skin time-buddy-chunky-sm" points="86,43 83,20 65,34" />
        <polygon className="time-buddy-inner" points="39,38 40.5,27 49,33.5" />
        <polygon className="time-buddy-inner" points="81,38 79.5,27 71,33.5" />
      </>
    )
  }
  if (kind === 'bolt') {
    return (
      <>
        {cape}
        {/* Its ears: two knobs on short stalks (headphones take their place). */}
        {gear !== 'headphones' && (
          <>
            <path className="time-buddy-stalk" d="M28 52 l-8 -4 M92 52 l8 -4" />
            <circle className="time-buddy-bulb" cx="18.5" cy="47" r="3.6" />
            <circle className="time-buddy-bulb" cx="101.5" cy="47" r="3.6" />
          </>
        )}
        {!bare && <path className="time-buddy-bulb time-buddy-lamp" d="M52.5 34 a7.5 8.5 0 0 1 15 0 z" />}
      </>
    )
  }
  return cape || null
}

function body(kind: BuddyKind): ReactNode {
  if (kind === 'hexi') return <polygon className="time-buddy-skin time-buddy-chunky" points="60,31 86.8,46.5 86.8,77.5 60,93 33.2,77.5 33.2,46.5" />
  if (kind === 'pip') return <circle className="time-buddy-skin" cx="60" cy="62" r="37.5" />
  if (kind === 'miu') return <rect className="time-buddy-skin" x="25" y="31" width="70" height="67" rx="27" />
  if (kind === 'nimbo') {
    // A cloud: one puff on top, two at its shoulders, two at its sides, on a rounded base.
    return (
      <g className="time-buddy-skin">
        <circle cx="60" cy="47" r="23" />
        <circle cx="39" cy="56" r="16" />
        <circle cx="82" cy="53.5" r="17.5" />
        <circle cx="37.5" cy="80" r="15.5" />
        <circle cx="83" cy="80" r="15.5" />
        <rect x="30" y="62" width="60" height="36.5" rx="15" />
      </g>
    )
  }
  if (kind === 'bolt') return <rect className="time-buddy-skin" x="27" y="33" width="66" height="65" rx="15" />
  return <path className="time-buddy-skin" d="M63 13 C 61 29 95.5 41 95.5 63 A 35.5 35.5 0 0 1 24.5 63 C 24.5 46 46 37 63 13 Z" />
}

/** What sits on the body: Miu's whiskers and nose, the bright heart of Ember's flame, Bolt's screen and rivets. */
function front(kind: BuddyKind): ReactNode {
  if (kind === 'miu') {
    return (
      <>
        <path className="time-buddy-whisker" d="M33 67 h-9 M34 72 l-8 3 M87 67 h9 M86 72 l8 3" />
        <path className="time-buddy-mouth" d="M57.6 66.5 h4.8 l-2.4 2.8 z" />
      </>
    )
  }
  if (kind === 'ember') return <path className="time-buddy-glow" d="M62 23 C 61 32 73.5 38 72 47 C 66 43.5 58 43.5 53 47 C 52.5 39 59 34 62 23 Z" />
  if (kind === 'bolt') {
    return (
      <>
        <rect className="time-buddy-panel" x="33.5" y="45" width="53" height="42" rx="11" />
        <circle className="time-buddy-inner" cx="34" cy="92.5" r="1.8" />
        <circle className="time-buddy-inner" cx="86" cy="92.5" r="1.8" />
      </>
    )
  }
  return null
}

function face(mood: Mood, gear: Gear | null): ReactNode {
  const asleep = mood === 'sleepy'
  const joy = mood === 'party'
  return (
    <>
      <circle className="time-buddy-cheek" cx="38.5" cy="68" r="4.6" />
      <circle className="time-buddy-cheek" cx="81.5" cy="68" r="4.6" />
      {asleep && <path className="time-buddy-line" d="M41 58 q6 4.5 12 0 M67 58 q6 4.5 12 0" />}
      {joy && <path className="time-buddy-line" d="M41 59.5 q6 -7.5 12 0 M67 59.5 q6 -7.5 12 0" />}
      {!asleep && !joy && (
        <g className="time-buddy-eyes">
          <ellipse className="time-buddy-eye" cx="47" cy="57" rx="7" ry="8" />
          <ellipse className="time-buddy-eye" cx="73" cy="57" rx="7" ry="8" />
          <circle className="time-buddy-pupil" cx="48.5" cy="58" r="3.7" />
          <circle className="time-buddy-pupil" cx="71.5" cy="58" r="3.7" />
          <circle className="time-buddy-glint" cx="49.9" cy="56.4" r="1.25" />
          <circle className="time-buddy-glint" cx="72.9" cy="56.4" r="1.25" />
        </g>
      )}
      {asleep && <ellipse className="time-buddy-mouth" cx="60" cy="74" rx="2.8" ry="3.3" />}
      {mood === 'ready' && <path className="time-buddy-line" d="M53.5 71 q6.5 5.5 13 0" />}
      {mood === 'busy' && <path className="time-buddy-line" d="M52 70.5 q8 8 16 0" />}
      {mood === 'proud' && (
        <>
          <path className="time-buddy-mouth" d="M50.5 69 q9.5 12.5 19 0 z" />
          <ellipse className="time-buddy-tongue" cx="60" cy="75.4" rx="4.2" ry="2.3" />
        </>
      )}
      {joy && (
        <>
          <path className="time-buddy-mouth" d="M48.5 68 q11.5 16.5 23 0 z" />
          <ellipse className="time-buddy-tongue" cx="60" cy="76.6" rx="5.2" ry="2.9" />
        </>
      )}
      {/* Shades sit over the eyes, whatever they are doing behind them. */}
      {gear === 'shades' && (
        <g data-gear="shades">
          <path className="time-gear-bar" d="M57 53.5 h6 M36.5 53.5 l-6.5 -2.5 M83.5 53.5 l6.5 -2.5" />
          <path className="time-gear-ink" d="M36 50.5 h21.5 v6 a10.75 9.5 0 0 1 -21.5 0 z" />
          <path className="time-gear-ink" d="M62.5 50.5 h21.5 v6 a10.75 9.5 0 0 1 -21.5 0 z" />
          <path className="time-gear-glint" d="M40.5 55 l4.5 -2.8 M67 55 l4.5 -2.8" />
        </g>
      )}
    </>
  )
}

/** A hat, drawn with its rim on y = 32 and moved to where the character's head takes it. */
function hat(kind: BuddyKind, gear: 'cap' | 'tophat'): ReactNode {
  const { y, s } = RIG[kind].hat
  return (
    <g data-gear={gear} transform={`translate(0 ${y}) translate(60 32) scale(${s}) translate(-60 -32)`}>
      {gear === 'cap' ? (
        <>
          <path className="time-gear-brim" d="M77 26.5 Q93 24.5 99.5 32.5 Q88 35 78 32 Z" />
          <path className="time-gear-cap" d="M39 32 Q39 13.5 60 13.5 Q81 13.5 81 32 Z" />
          <path className="time-gear-glint" d="M46.5 27 Q47.5 19.5 55 16.8" />
          <circle className="time-gear-gold" cx="60" cy="13.5" r="2.5" />
        </>
      ) : (
        <>
          <path className="time-gear-hat" d="M46.5 28 L48 6.5 Q60 3.5 72 6.5 L73.5 28 Z" />
          <path className="time-gear-gold" d="M47 20.5 h26 l0.4 5.5 h-26.8 z" />
          <rect className="time-gear-hat" x="38.5" y="26.5" width="43" height="5.5" rx="2.75" />
        </>
      )}
    </g>
  )
}

/** Headphones: a band over the head from ear to ear, a cup on each. */
function headphones(kind: BuddyKind): ReactNode {
  const { ear, top, face: dy } = RIG[kind]
  const cy = 60 + dy
  const from = cy - 8
  // The band is one curve; this is where its handles go for its highest point to clear the head by three.
  const handle = (top - 3 - 0.25 * from) / 0.75
  const left = 60 - ear
  const right = 60 + ear
  return (
    <g data-gear="headphones">
      <path className="time-gear-band" d={`M${left} ${from} C ${left} ${handle} ${right} ${handle} ${right} ${from}`} />
      <rect className="time-gear-phones" x={left - 5.5} y={cy - 10} width="11" height="20" rx="5" />
      <rect className="time-gear-phones" x={right - 5.5} y={cy - 10} width="11" height="20" rx="5" />
      <circle className="time-gear-gold" cx={left} cy={cy} r="2.4" />
      <circle className="time-gear-gold" cx={right} cy={cy} r="2.4" />
    </g>
  )
}

export function Buddy({ kind, mood = 'ready', size = 64, crown = false, gear = null, still = false, className = '' }: {
  kind: BuddyKind
  mood?: Mood
  /** The side of its square, in pixels. */
  size?: number
  /** The week's leader's crown. */
  crown?: boolean
  /** What it wears (the outfit the person's level unlocked); a crown takes the place of a hat or headphones. */
  gear?: Gear | null
  /** Drawn without motion (a row of a list, where many moving at once would be noise). */
  still?: boolean
  className?: string
}) {
  // What is worn on the head gives way to the crown; a hat (not headphones) takes the place of what sits on top.
  const worn = crown && topGear(gear) ? null : gear
  const hatted = worn === 'cap' || worn === 'tophat'
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden focusable="false" data-kind={kind} data-mood={mood}
      data-crown={crown ? 'true' : undefined} data-gear={worn ?? undefined} data-still={still ? 'true' : undefined} className={`time-buddy shrink-0 ${className}`}>
      <ellipse className="time-buddy-shadow" cx="60" cy="110" rx="27" ry="4.5" />
      <g className="time-buddy-all">
        {back(kind, crown || hatted, worn)}
        <line className="time-buddy-limb time-buddy-arm-l" x1="31" y1="68" x2="18" y2="80" />
        <line className="time-buddy-limb time-buddy-arm-r" x1="89" y1="68" x2="102" y2="80" />
        <ellipse className="time-buddy-foot" cx="47" cy="101" rx="8.5" ry="5" />
        <ellipse className="time-buddy-foot" cx="73" cy="101" rx="8.5" ry="5" />
        {body(kind)}
        <ellipse className="time-buddy-shine" cx="45" cy="43" rx="10.5" ry="5.5" transform="rotate(-28 45 43)" />
        {front(kind)}
        <g transform={`translate(0 ${RIG[kind].face})`}>{face(mood, worn)}</g>
        {worn === 'bowtie' && (
          <g data-gear="bowtie">
            <path className="time-gear-ink" d="M60 88 L47 82.5 Q45.4 88 47 93.5 Z" />
            <path className="time-gear-ink" d="M60 88 L73 82.5 Q74.6 88 73 93.5 Z" />
            <circle className="time-gear-gold" cx="60" cy="88" r="3.3" />
          </g>
        )}
        {worn === 'headphones' && headphones(kind)}
        {hatted && hat(kind, worn)}
        {crown && (
          <g transform={`translate(0 ${RIG[kind].crown})`}>
            <path className="time-buddy-crown" d="M42 27 l2.5 -15.5 l8 9 l7.5 -12.5 l7.5 12.5 l8 -9 l2.5 15.5 z" />
            <circle className="time-buddy-gem" cx="60" cy="21.5" r="2.2" />
          </g>
        )}
      </g>
      {mood === 'sleepy' && (
        <g className="time-buddy-zzz">
          <path d="M88 35 h7 l-7 8 h7" />
          <path d="M98.5 23 h5.5 l-5.5 6.5 h5.5" />
          <path d="M106 12.5 h4.5 l-4.5 5 h4.5" />
        </g>
      )}
      {mood === 'party' && (
        <g className="time-buddy-sparks">
          <path d="M14 26 l1.9 5.2 l5.2 1.9 l-5.2 1.9 l-1.9 5.2 l-1.9 -5.2 l-5.2 -1.9 l5.2 -1.9 z" />
          <path d="M105 30 l1.6 4.4 l4.4 1.6 l-4.4 1.6 l-1.6 4.4 l-1.6 -4.4 l-4.4 -1.6 l4.4 -1.6 z" />
          <path d="M97 4 l1.2 3.3 l3.3 1.2 l-3.3 1.2 l-1.2 3.3 l-1.2 -3.3 l-3.3 -1.2 l3.3 -1.2 z" />
        </g>
      )}
    </svg>
  )
}
