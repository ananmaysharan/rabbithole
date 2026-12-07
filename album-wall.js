// At the bottom of the wall, a pair of columns can take 2×2 squares with
// individual covers filling around them. Each 2×2 uses three fewer albums.
// Keeping one such finish available lets the skyline take larger, irregular
// steps without ever stranding a hole or an unfinished last row.
function findFinish(heights, remaining) {
  const width = heights.length
  const used = heights.reduce((sum, h) => sum + h, 0)
  const first = Math.max(...heights, Math.ceil((used + remaining) / width))
  // Six heights cover both the area remainder modulo three and the pair parity.
  for (let rows = first; rows < first + 6; rows++) {
    const pairs = (rows * width - used - remaining) / 3
    if (!Number.isInteger(pairs)) continue
    let capacity = 0
    for (let x = 0; x + 1 < width; x += 2) {
      capacity += Math.floor((rows - Math.max(heights[x], heights[x + 1])) / 2)
    }
    if (pairs <= capacity) return { rows, pairs }
  }
  return null
}

function finishSlots(heights, { rows, pairs }) {
  const slots = []
  for (let x = 0; x < heights.length; x += 2) {
    const hasPair = x + 1 < heights.length
    const top = hasPair ? Math.max(heights[x], heights[x + 1]) : rows
    const count = Math.min(pairs, Math.floor((rows - top) / 2))
    for (let i = 0; i < count; i++) slots.push({ x, y: top + i * 2, size: 2 })
    pairs -= count
    for (let col = x; col < Math.min(x + 2, heights.length); col++) {
      for (let y = heights[col]; y < rows; y++) {
        if (y < top || y >= top + count * 2) slots.push({ x: col, y, size: 1 })
      }
    }
  }
  // Pop the reserved slots in reading order through the same listening-history window.
  return slots.sort((a, b) => b.y - a.y || b.x - a.x)
}

export const wallControls = {
  packing: { type: 'select', default: 'best', options: [
    { value: 'best', label: 'Best-fit skyline' },
    { value: 'first', label: 'First-ledge skyline' },
  ] },
  maxSpan: [4, 2, 6, 1],
  extraColumns: [1, -4, 12, 1],
  playWeight: [1, 0.25, 2, 0.25],
  lookAhead: [16, 1, 40, 1],
  gutter: [8, 0, 18, 1],
  reset: { type: 'action', label: 'Reset to defaults' },
}

export const wallDefaults = {
  packing: wallControls.packing.default,
  maxSpan: wallControls.maxSpan[0],
  extraColumns: wallControls.extraColumns[0],
  playWeight: wallControls.playWeight[0],
  lookAhead: wallControls.lookAhead[0],
  gutter: wallControls.gutter[0],
}

function closestAlbum(pending, sizes, span, lookAhead) {
  let cost = Infinity, index = 0
  for (let i = 0; i < pending.length; i++) {
    const difference = span - sizes[pending[i]]
    const score = Math.abs(difference) * (difference > 0 ? 2 : 1) + i / lookAhead
    if (score < cost) { cost = score; index = i }
  }
  return { index, cost }
}

// A ledge can accept a square at either end without leaving a hole below it.
// Best fit also searches the other lowest ledges and rewards flush edges.
function chooseTile(heights, pending, sizes, remaining, placed, { packing, maxSpan, lookAhead }) {
  const y = Math.min(...heights)
  const bestFit = packing === 'best'
  const preferRight = placed % 7 === 2 || placed % 7 === 5
  const choices = Array.from({ length: Math.min(maxSpan, heights.length) }, (_, i) => closestAlbum(pending, sizes, i + 1, lookAhead))
  let best = null, bestCost = Infinity
  for (let left = heights.indexOf(y); left !== -1; ) {
    let right = left + 1
    while (heights[right] === y) right++
    for (let size = 1; size <= Math.min(maxSpan, right - left); size++) {
      const first = preferRight ? right - size : left
      const other = preferRight ? left : right - size
      for (const x of bestFit && first !== other ? [first, other] : [first]) {
        const after = heights.slice()
        after.fill(y + size, x, x + size)
        if (!findFinish(after, remaining - 1)) continue
        const flushEdges = Number(right - left === size)
          + Number(heights[x - 1] === y + size) + Number(heights[x + size] === y + size)
        const fitBonus = bestFit ? flushEdges * 0.24 : 0
        const choice = choices[size - 1]
        const cost = choice.cost - fitBonus
        if (cost < bestCost) { bestCost = cost; best = { x, y, size, index: choice.index } }
      }
    }
    if (!bestFit) break
    left = heights.indexOf(y, right)
  }
  return best
}

export function tileAlbums(albums, targetColumns, settings = wallDefaults) {
  if (!albums.length) return { columns: 1, rows: 0, tiles: [] }
  const { maxSpan, playWeight, lookAhead } = settings
  const sizes = albums.map(({ plays }) =>
    Math.min(maxSpan, 1 + Math.floor(playWeight * Math.log2(Math.max(1, plays || 1)))))
  const area = sizes.reduce((sum, size) => sum + size * size, 0)
  let columns = Math.min(albums.length, Math.max(1, targetColumns), Math.ceil(Math.sqrt(area * 1.6)))
  // A width coprime to three can accommodate any remainder at the bottom.
  if (columns % 3 === 0 && columns < albums.length) columns--
  let heights = Array(columns).fill(0)
  while (!findFinish(heights, albums.length)) heights = Array(--columns).fill(0)

  const tiles = new Array(albums.length)
  let pending = [], reserved = null
  for (let placed = 0; placed < albums.length; placed++) {
    if (!pending.length) {
      pending = Array.from({ length: Math.min(lookAhead, albums.length - placed) }, (_, i) => placed + i)
    }
    const remaining = albums.length - placed
    let best = reserved ? null : chooseTile(heights, pending, sizes, remaining, placed, settings)
    if (!best) {
      reserved ??= finishSlots(heights, findFinish(heights, remaining))
      const slot = reserved.pop()
      best = { ...slot, index: closestAlbum(pending, sizes, slot.size, lookAhead).index }
    }
    const { x, y, size } = best
    const [index] = pending.splice(best.index, 1)
    tiles[index] = { x, y, size }
    heights.fill(y + size, x, x + size)
  }
  return { columns, rows: Math.max(...heights), tiles }
}
