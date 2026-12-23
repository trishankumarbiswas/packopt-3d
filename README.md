# PackOpt 3D

Browser-based 3D container, Indian commercial truck, and Indian Railways freight wagon load planner.

- **Instant 3D Packing Engine:** Extreme-Point + SKU-Block slab solver with gravity/support checks, `Keep Upright`, `No Rotation`, `Non-Stackable`, `Fragile`, `Max Stack Weight`, and multi-container auto-spill.
- **Indian & Global Presets:** ISO `20ft` / `40ft` / `40ft HC` / `45ft HC`, Indian trucks (`Tata Ace`, `14ft`/`19ft Eicher`, `20ft Truck`, `32ft SXL`/`MXL`/`MXL HC`), Indian Railways RDSO wagons (`BCN`, `BCNHL`, `BOXNHA`), and `EUR`/`ISO` pallets.
- **Interactive Controls:** Orbit/zoom/pan in 3D (touch-friendly on mobile), click any carton to nudge/rotate/drop/remove, loading playback scrubber (`1×` / `2×` / `4×`), axle-load & CoG diagram, CSV import/export, and print-to-PDF reports with 4 captured 3D views.
- **100% Client-Side:** Zero backend required, saves state locally in `localStorage`.

## Local Development

```bash
npm install
npm run dev
```

## Build & Tests

```bash
npx tsc -b
npm run build
npx vitest run
```

## Deploy to Vercel

1. Import this repository in [Vercel](https://vercel.com/new).
2. Vercel auto-detects Vite (`npm run build` → `dist`).
3. Click **Deploy** to get a live HTTPS URL.
