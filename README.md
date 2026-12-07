# sudoku

Sudoku generator, solver and player in the browser (p5.js). Supports 4×4, 9×9 and 16×16 grids, with NRC and jigsaw variants.

**Play:** http://raw.githack.com/windancert/sudoku/master/index.html

![NRC sudoku in progress](screenshot.png)

## Playing
- Empty cells show small numbers. Click one to fill it in.
  - **Blue**: right. **Red**: wrong. Click again to clear.
  - When the puzzle is solved, your numbers turn **green**.
- **helper** on: only the numbers still possible are shown, and they update as you fill cells.

## Controls
| | |
|---|---|
| `base` | 2, 3 or 4 → 4×4, 9×9 or 16×16 |
| `nrc` | extra windows (NRC / Windoku): each also holds every number once |
| `jigsaw` | irregular box shapes |
| `create` | new puzzle with a random seed |
| `seed` + `create_from_seed` | the same seed and settings give the same puzzle |
| `solve` / `stop` | fill in the solution / stop a running task |

## Run locally
Run `server.bat` (needs Python), or serve the folder with any static web server, and open http://localhost:8000.

## How it works
The solver tracks each cell's candidates as a bitmask and propagates naked and hidden singles; it only backtracks when that gets stuck. `create` fills an empty grid, then removes clues as long as the solution stays unique. It runs in time slices, so the page stays responsive.
