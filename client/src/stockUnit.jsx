import { useEffect, useState } from 'react';

// Show what is left in packs (default) or in pieces. Remembered on this device and shared by every screen.
const KEY = 'pos_stock_unit';
const EVENT = 'pos:stock-unit';
let current = null;
const read = () => { if (current === null) { try { current = localStorage.getItem(KEY) === 'piece' ? 'piece' : 'pack'; } catch { current = 'pack'; } } return current; };
const save = (unit) => { current = unit; try { localStorage.setItem(KEY, unit); } catch { /* private mode */ } window.dispatchEvent(new Event(EVENT)); };

export function useStockUnit() {
  const [unit, setUnit] = useState(read);
  useEffect(() => {
    const on = () => setUnit(read());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return unit;
}

export function StockUnitToggle() {
  const unit = useStockUnit();
  return (
    <div className="view-toggle unit-toggle" role="group" aria-label="Show stock in">
      <button type="button" className={unit === 'pack' ? 'on' : ''} onClick={() => save('pack')} aria-pressed={unit === 'pack'}>Packs</button>
      <button type="button" className={unit === 'piece' ? 'on' : ''} onClick={() => save('piece')} aria-pressed={unit === 'piece'}>Pcs</button>
    </div>
  );
}
