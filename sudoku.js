let my_sudoku;

let settings = {}
settings.base = 2
settings.nrc = false
settings.jigsaw = false; 

settings.helper = true
settings.status = "idle"
settings.seed = 1

// seeded random generator (mulberry32): all randomness goes through rng(),
// so the same seed always gives the same puzzle
function mulberry32(a) {
  return function() {
    a |= 0; a = a + 0x6D2B79F5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
let rng = mulberry32(settings.seed)
let seed_ctrl   // dat.GUI controller of the seed field

// solver yields control back to the browser every this many iterations
const YIELD_EVERY = 200
// time slice (ms) the solver may run before letting the browser draw
const SLICE_MS = 25
// jigsaw layouts can be unsolvable (or take ages): give up on a layout after this
// many iterations and try a fresh layout. Search time is heavy-tailed, so restarting
// with a modest limit is much faster on average than waiting long on one layout.
// (most solvable 9x9 layouts need < 200 iterations with the propagating solver)
const JIGSAW_ITERATION_LIMIT = { 2: 500, 3: 2000, 4: 20000 }
const JIGSAW_MAX_LAYOUTS = 50

//============================================================
function setup() {

  createCanvas(windowHeight, windowHeight);

  frameRate(10);


  my_sudoku = new sudoku(settings.base, settings.nrc )


  this.gui = new dat.GUI({ width: 400 });
  this.gui.add(settings, "base", [2, 3, 4])
  this.gui.add(settings, "nrc")
  this.gui.add(settings, "jigsaw")
  this.gui.add(this, "create")
  // no .listen(): dat.GUI would overwrite a number box every frame, even while typing
  seed_ctrl = this.gui.add(settings, "seed").step(1)
  this.gui.add(this, "create_from_seed")
  this.gui.add(this, "solve")
  this.gui.add(this, "stop")
  // status uses the full row width (no label) so the whole text fits
  let status_ctrl = this.gui.add(settings, "status").name("").listen()
  status_ctrl.domElement.previousElementSibling.style.display = "none"
  status_ctrl.domElement.style.width = "100%"
  this.gui.add(settings, "helper")


}

//============================================================
// async task runner: runs a generator in time slices so the UI stays responsive
let task = null
let task_phase = ""

function runTask(gen) {
  stopTask(false)
  const t = { gen: gen, start: Date.now() }
  task = t
  function step() {
    if (task !== t) return // stopped or replaced
    const deadline = performance.now() + SLICE_MS
    try {
      while (performance.now() < deadline) {
        if (t.gen.next().done) {
          task = null
          return
        }
      }
    } catch (e) {
      task = null
      settings.status = "error: " + e.message
      throw e
    }
    let progress = my_sudoku.progress ? " " + my_sudoku.progress : ""
    settings.status = task_phase + progress + " | " + my_sudoku.iteration_counter + " it, " +
                      ((Date.now() - t.start) / 1000).toFixed(1) + "s"
    setTimeout(step, 0)
  }
  setTimeout(step, 0)
}

function stopTask(report) {
  if (task) {
    const t = task
    task = null
    t.gen.return() // runs finally-blocks (swipe restores the cell under test)
    if (report) settings.status = "stopped: " + settings.status
  }
}

function stop() {
  stopTask(true)
}

// create a new puzzle with a fresh random seed (shown in the seed field)
function create() {
  settings.seed = Math.floor(Math.random() * 1000000)
  seed_ctrl.updateDisplay()
  runTask(createTask())
}

// create the puzzle for the seed in the seed field: same seed + same settings
// (base, nrc, jigsaw) gives the same puzzle
function create_from_seed() {
  runTask(createTask())
}

function* createTask() {
  rng = mulberry32(settings.seed)
  let start = Date.now()
  let base = parseInt(settings.base)
  let max_layouts = settings.jigsaw ? JIGSAW_MAX_LAYOUTS : 1
  let solved = false
  for (let attempt = 1; attempt <= max_layouts && !solved; attempt++) {
    my_sudoku = new sudoku(base, settings.nrc, settings.jigsaw)
    task_phase = settings.jigsaw ? "filling (jigsaw layout " + attempt + ")" : "filling"
    let limit = settings.jigsaw ? JIGSAW_ITERATION_LIMIT[base] : 0
    let found = yield* my_sudoku.solve(limit)
    solved = (found > 0)
    if (!solved) {
      console.log("layout " + attempt + ": " + (my_sudoku.aborted ?
        "gave up after " + my_sudoku.iteration_counter + " iterations" : "no solution exists"))
    }
  }
  if (!solved) {
    settings.status = settings.jigsaw ?
      "failed: no solvable jigsaw layout found in " + max_layouts + " tries" :
      "failed: no solution exists"
    return
  }
  console.log(" creation " + my_sudoku.iteration_counter)
  my_sudoku.consoleLog()
  my_sudoku.storeSolution()

  task_phase = "removing clues"
  yield* my_sudoku.swipe()
  let secs = (Date.now() - start) / 1000
  let clues = my_sudoku.cells_all.filter(c => c.value != 0).length
  console.log(" swiped " + my_sudoku.iteration_counter + " d_time " + secs)
  my_sudoku.consoleLog()
  my_sudoku.consoleLog2()
  my_sudoku.progress = ""
  settings.status = "done: seed " + settings.seed + ", " + clues + " clues in " + secs.toFixed(1) + "s"
}

function solve() {
  runTask(solveTask())
}

function* solveTask() {
  console.log("solving")
  let start = Date.now()
  task_phase = "solving"
  my_sudoku.progress = ""
  let found = yield* my_sudoku.solve()
  let secs = ((Date.now() - start) / 1000).toFixed(1)
  settings.status = found > 0 ?
    "solved in " + my_sudoku.iteration_counter + " it, " + secs + "s" :
    "no solution exists"
}

//============================================================
function draw() {
  let canv_size ;
  if (windowWidth < windowHeight) {
    canv_size = windowWidth
  } else{
    canv_size = windowHeight 
  }
  my_sudoku.draw(canv_size-20)

}

function mousePressed(event) {
  // ignore clicks on the dat.GUI panel (it floats over the canvas)
  if (event && event.target && event.target.tagName !== "CANVAS") return
  // no playing while the solver is busy with the board
  if (task) return
  if (my_sudoku.click(mouseX, mouseY) && my_sudoku.isComplete()) {
    settings.status = "solved, well done!"
  }
}


//============================================================
function windowResized() {
  resizeCanvas(windowHeight, windowHeight);
}

//============================================================
class sudoku {
  constructor(base, nrc_trick, jigsaw) {
    this.base = base
    this.depth = base*base;
    this.cell_cnt = this.depth*this.depth;
    this.jigsaw = jigsaw
    this.iteration_counter = 0
    this.max_iterations = 0
    this.aborted = false
    this.progress = ""

    // create all cells
    this.cells = new Array(this.depth)
    this.cells_all = new Array(this.cell_cnt)
    for (let r = 0; r < this.depth; r++) {
      this.cells[r] = new Array(this.depth)
      for ( let c = 0; c < this.depth ; c++) {
        this.cells[r][c] = new Cell(this.depth, r,c);
        this.cells_all[r*this.depth + c] = this.cells[r][c]
      }
    }

    //create line fields (arrays of cells)
    for (let r = 0 ; r < this.depth; r++){
      let field = new Field("column")
      for ( let c = 0; c < this.depth ; c++) {
        field.addCell(this.cells[r][c])
        this.cells[r][c].addField(field)
      }
    }
    for (let c = 0 ; c < this.depth; c++){
      let field = new Field("row")
      for ( let r = 0; r < this.depth ; r++) {
        field.addCell(this.cells[r][c])
        this.cells[r][c].addField(field)
      }
    }
    let square_fields = []
    let colors = []
    for ( let r = 0; r < this.base; r ++) {
      let col_row = []
      for ( let c = 0; c < this.base; c ++) {
        col_row.push(regionColor(r * this.base + c))
      }
      colors.push(col_row)
    }

    // Create the sudoku fields: There are 9 when your base is 3.
    for (let fi = 0; fi < this.base; fi++) {
      for (let fj = 0; fj < this.base; fj++) {
        let field = new Field("square", colors[fi][fj])
        square_fields.push(field);
        for (let r = fi*this.base; r < fi*this.base+this.base; r++) {
          for (let c = fj*this.base; c < fj*this.base+this.base; c++) {
            field.addCell(this.cells[r][c])
            this.cells[r][c].addField(field)
          }
        }
      }
    }
    // create the extra NRC field
    if (nrc_trick) {
        for (let a = 0; a < (this.base-1); a++)
        {
          for (let b = 0; b < (this.base-1); b++)
          {
              let field = new Field("nrc")
              for (let fr = 0; fr < this.base; fr++)
              {
                for (let fc = 0; fc < this.base; fc++)
                {
                    let r = fr + (a*(this.base+1)+1);
                    let c = fc + (b*(this.base+1)+1);
                    
                    field.addCell(this.cells[r][c]);
                    this.cells[r][c].addField(field);

                }
              }
          }
        }
    }

    if (jigsaw) {
      console.log("jigsaw")
      for (let i = 0 ; i < 100; i ++) {
        let r =  Math.floor(rng() * this.depth)
        let c =  Math.floor(rng() * this.depth)
        let cell_a = this.cells[r][c];
        // try swap partners in random order, so the layout is not biased to the top-left
        for (let cell_c of arrayShuffle(this.cells_all.slice())) {
          if (cell_a != cell_c) {
            if (cell_a.fields["square"] != cell_c.fields["square"]) {
              this.swapField ( cell_a, cell_c)
              if (!this.isValidField(cell_a) || !this.isValidField(cell_c) ) {
                this.swapField ( cell_a, cell_c)
              } else {
                break // swap was succes, next cell
              }
            }
          }
        }
      }



    }

  }

  // ---------------------------------------------------------------
  // Solver. Works on candidate bitmasks (bit v-1 set = value v still possible),
  // one Int32Array entry per cell (cells_all index). Every assignment is
  // propagated with two rules:
  //   naked single : a cell with one candidate left -> remove it from its peers
  //   hidden single: a value with one place left in a field -> put it there
  // Only when propagation is stuck does the search guess (cell with fewest
  // candidates, values in seeded-random order). All generators: drive them with
  // runTask, or yield* from another task.

  // collect the fields (rows, columns, squares / jigsaw shapes, nrc) as index lists.
  // Call before solving: jigsaw shapes are only known after construction.
  buildUnits() {
    let fields = new Set()
    for (let cell of this.cells_all) {
      for (let field of Object.values(cell.fields)) fields.add(field)
    }
    this.units = []
    this.cell_units = this.cells_all.map(() => [])
    let peer_sets = this.cells_all.map(() => new Set())
    for (let field of fields) {
      let u = this.units.length
      let idx = [...field.cells].map(cell => cell.index)
      this.units.push(idx)
      for (let i of idx) {
        this.cell_units[i].push(u)
        for (let j of idx) if (j != i) peer_sets[i].add(j)
      }
    }
    this.peers = peer_sets.map(s => [...s])
    this.full_mask = (1 << this.depth) - 1
  }

  // candidates for the current cell values, propagated; null if contradictory
  initialCandidates() {
    let cand = new Int32Array(this.cell_cnt).fill(this.full_mask)
    for (let cell of this.cells_all) {
      if (cell.value != 0 && !this.assign(cand, cell.index, 1 << (cell.value - 1))) {
        return null
      }
    }
    return cand
  }

  // make bit the only candidate of cell i; false on contradiction
  assign(cand, i, bit) {
    let other = cand[i] & ~bit
    while (other) {
      let b = other & -other
      other ^= b
      if (!this.eliminate(cand, i, b)) return false
    }
    return true
  }

  // remove candidate bit from cell i and propagate; false on contradiction
  eliminate(cand, i, bit) {
    if (!(cand[i] & bit)) return true
    cand[i] &= ~bit
    let left = cand[i]
    if (left == 0) return false
    // naked single: the remaining value can not be in any peer
    if ((left & (left - 1)) == 0) {
      for (let p of this.peers[i]) {
        if (!this.eliminate(cand, p, left)) return false
      }
    }
    // hidden single: in each field of i, where can bit still go?
    for (let u of this.cell_units[i]) {
      let count = 0, place = -1
      for (let j of this.units[u]) {
        if (cand[j] & bit) {
          count++
          place = j
          if (count > 1) break
        }
      }
      if (count == 0) return false
      if (count == 1 && !this.assign(cand, place, bit)) return false
    }
    return true
  }

  // backtracking search with propagation.
  //   returns number of solutions found (stops at to_find); the first one is
  //   stored in this.found_solution
  *search(cand, found, to_find) {
    this.iteration_counter += 1
    if (this.iteration_counter % YIELD_EVERY == 0) {
      yield
    }
    if (this.max_iterations > 0 && this.iteration_counter > this.max_iterations) {
      this.aborted = true
      return found
    }
    // cell with fewest candidates (more than one)
    let best = -1, best_count = this.depth + 1
    for (let i = 0; i < this.cell_cnt; i++) {
      let n = bitCount(cand[i])
      if (n > 1 && n < best_count) {
        best = i
        best_count = n
        if (n == 2) break
      }
    }
    if (best < 0) {
      // every cell has exactly one candidate: a solution
      if (found == 0) this.found_solution = cand.slice()
      return found + 1
    }
    let bits = []
    for (let m = cand[best]; m; m &= m - 1) bits.push(m & -m)
    arrayShuffle(bits)
    for (let bit of bits) {
      let next = cand.slice()
      if (this.assign(next, best, bit)) {
        found = yield* this.search(next, found, to_find)
        if (found >= to_find || this.aborted) break
      }
    }
    return found
  }

  // number of solutions for the current cell values, counting up to to_find
  *countSolutions(to_find) {
    this.found_solution = null
    let cand = this.initialCandidates()
    if (cand == null) return 0
    return yield* this.search(cand, 0, to_find)
  }

  // overall solver: fills the empty cells with a solution.
  //   max_iterations: give up after this many iterations (0 = no limit), sets this.aborted
  //   returns number of solutions found (0 or 1)
  *solve(max_iterations = 0) {
    this.iteration_counter = 0
    this.max_iterations = max_iterations
    this.aborted = false
    this.buildUnits()
    let found = yield* this.countSolutions(1)
    if (found > 0) {
      for (let cell of this.cells_all) {
        if (cell.value == 0) {
          cell.fillPossibleValue(32 - Math.clz32(this.found_solution[cell.index]))
        }
      }
    }
    return found
  }

  // remove clues (from a filled grid) as long as the solution stays unique
  *swipe() {
    this.iteration_counter = 0
    this.max_iterations = 0
    this.aborted = false
    this.buildUnits()
    // shuffle a copy: cells_all keeps its row-by-row index order
    let swipe_cells = arrayShuffle(this.cells_all.slice())
    let cell = null
    let cell_value_backup = 0
    try {
      for (let i = 0; i < swipe_cells.length; i++) {
        this.progress = (i + 1) + "/" + swipe_cells.length
        cell = swipe_cells[i]
        cell_value_backup = cell.value
        cell.value = 0
        if ((yield* this.countSolutions(2)) != 1) {
          cell.value = cell_value_backup   // needed: without it there are more solutions
        }
        cell = null
        yield
      }
    } finally {
      // also runs when stopped: restore the cell under test, so a stopped
      // swipe leaves a valid (non-minimal) puzzle
      if (cell != null) {
        cell.value = cell_value_backup
      }
      this.markGiven()
    }

    return this.iteration_counter
  }
  // remember the full grid as the solution (call when all cells are filled)
  storeSolution() {
    for (let cell of this.cells_all) {
      cell.solution = cell.value
    }
  }

  // the currently filled cells are the puzzle's clues
  markGiven() {
    for (let cell of this.cells_all) {
      cell.given = (cell.value != 0)
    }
  }

  isComplete() {
    return this.cells_all.every(cell => cell.value != 0)
  }

  // the small candidate numbers shown in an empty cell
  shownCandidates(cell) {
    if (settings.helper) {
      return cell.getPossibleValues()
    }
    let all = []
    for (let v = 1; v <= this.depth; v++) all.push(v)
    return all
  }

  // play: click a small number to fill it in; click your own (or red) entry to clear it.
  //   returns true if the board changed
  click(x,y) {
    if (!this.cell_w || x < 0 || y < 0 || x >= this.size || y >= this.size) return false
    // draw() puts r on the x axis and c on the y axis
    let r = Math.floor(x / this.cell_w)
    let c = Math.floor(y / this.cell_w)
    let cell = this.cells[r][c]
    if (cell.given) return false
    if (cell.value != 0 || cell.wrong != 0) {
      cell.clear()
      return true
    }
    // which small number was clicked (same layout as in draw)
    let sub_w = this.cell_w / this.base
    let sx = Math.min(this.base - 1, Math.floor((x - r * this.cell_w) / sub_w))
    let sy = Math.min(this.base - 1, Math.floor((y - c * this.cell_w) / sub_w))
    let v = sy * this.base + sx + 1
    if (!this.shownCandidates(cell).includes(v)) return false
    if (cell.isWrong(v)) {
      cell.wrong = v      // shown red, but does not count as filled
    } else {
      cell.value = v
    }
    return true
  }

  //-----------
  draw(size) {
    background(255, 255, 255);
    this.size = size

    // first cells
    this.base_w = size / this.base
    this.cell_w = size / this.depth
    let f_size = this.cell_w/2
    textSize(f_size)
    textAlign(CENTER, CENTER);
    // all cells filled: wrong entries are never filled in, so the board is solved
    let solved = this.isComplete()
    for (let r = 0 ; r < this.depth; r++) {
      for ( let c = 0; c < this.depth ; c++) {
        strokeWeight(0)
        fill(this.cells[r][c].color())
        rect(r*this.cell_w, c*this.cell_w, this.cell_w, this.cell_w)
        let x = (r+0.5) * this.cell_w
        let y = (c+0.5) * this.cell_w
        let cell = this.cells[r][c]
        if (cell.value != 0 || cell.wrong != 0) {
          // big number: black = clue, blue = your entry, red = wrong entry
          if (cell.wrong != 0) {
            fill(WRONG_COLOR)
          } else if (cell.given) {
            fill(CLUE_COLOR)
          } else {
            fill(solved ? SOLVED_COLOR : ENTRY_COLOR)
          }
          textSize(f_size)
          text(String(cell.wrong != 0 ? cell.wrong : cell.value), x, y )
        } else {
          // empty: small light numbers you can click
          fill(CAND_COLOR)
          let cd_w = this.cell_w / this.base
          textSize(f_size/this.base)
          for (let pv of this.shownCandidates(cell)) {
            let cd_x = r*this.cell_w + ((pv-1)%this.base + 0.5)*cd_w
            let cd_y = c*this.cell_w + (Math.floor((pv-1)/this.base) + 0.5)*cd_w
            text(String(pv), cd_x, cd_y )
          }
        }
      }
    }

    // lines afterwards: thin cell grid first, then the bold ones on top
    stroke(160)
    strokeWeight(1)
    for (let l = 1 ; l < this.depth; l++){
      let x = this.cell_w * l
      line(0, x, size, x);
      line(x, 0, x, size);
    }
    strokeCap(ROUND)
    // nrc windows: colored outline
    stroke(NRC_EDGE_COLOR)
    strokeWeight(Math.max(2, this.cell_w * 0.05))
    this.drawEdges((a, b) => a.fields["nrc"] == b.fields["nrc"], a => "nrc" in a.fields)
    // box edges (also the jigsaw shapes): bold black, and the outer border
    stroke(20)
    strokeWeight(Math.max(3, this.cell_w * 0.06))
    this.drawEdges((a, b) => a.fields["square"] == b.fields["square"], a => true)
  }

  // draw a line on every cell edge where same(cell, neighbour) is false.
  //   inside(cell): does the cell belong to a region at all (edges of the grid
  //   are only drawn for such cells)
  drawEdges(same, inside) {
    let w = this.cell_w
    for (let r = 0; r < this.depth; r++) {
      for (let c = 0; c < this.depth; c++) {
        let cell = this.cells[r][c]
        // r is on the x axis, c on the y axis (as in draw)
        let right = r + 1 < this.depth ? this.cells[r + 1][c] : null
        let below = c + 1 < this.depth ? this.cells[r][c + 1] : null
        let left = r > 0 ? this.cells[r - 1][c] : null
        let above = c > 0 ? this.cells[r][c - 1] : null
        if (!inside(cell)) continue
        if (right == null || !same(cell, right)) line((r + 1) * w, c * w, (r + 1) * w, (c + 1) * w)
        if (below == null || !same(cell, below)) line(r * w, (c + 1) * w, (r + 1) * w, (c + 1) * w)
        if (left == null || !same(cell, left)) line(r * w, c * w, r * w, (c + 1) * w)
        if (above == null || !same(cell, above)) line(r * w, c * w, (r + 1) * w, c * w)
      }
    }
  }

  //
  getNeighbours(cell) {
    let neighbours = [] 
    if (cell.r > 0) {
      neighbours.push(this.cells[cell.r-1][cell.c])
    }
    if (cell.r < (this.depth-1)) {
      neighbours.push(this.cells[cell.r+1][cell.c])
    }
    if (cell.c > 0) {
      neighbours.push(this.cells[cell.r][cell.c-1])
    }
    if (cell.c < (this.depth-1)) {
      neighbours.push(this.cells[cell.r][cell.c+1])
    }
    return neighbours
  }

  //
  isValidField(cell){
    let field_neighbours = new Set();
    this.addFieldNeighbours(field_neighbours, cell)
    return (field_neighbours.size == this.depth) 
  }
  addFieldNeighbours(field_neighbours, cell) {
    let neighbours = this.getNeighbours(cell)
    for (let neighbour of neighbours) {
      if ((!field_neighbours.has(neighbour)) && (neighbour.fields["square"] == cell.fields["square"])) {
        field_neighbours.add(neighbour)
        this.addFieldNeighbours(field_neighbours, neighbour)
      }
    }
  }

  //swap square field cell
  swapField(cell_a, cell_b) {
    let sq_field_a = cell_a.fields["square"]
    let sq_field_b = cell_b.fields["square"]
    cell_a.fields["square"] = sq_field_b
    cell_b.fields["square"] = sq_field_a
    sq_field_a.addCell(cell_b)
    sq_field_a.deleteCell(cell_a)
    sq_field_b.addCell(cell_a)
    sq_field_b.deleteCell(cell_b)
  }

  //-----------
  consoleLog() {
    for (let r = 0 ; r < this.depth; r++){
      let str = ""
      for ( let c = 0; c < this.depth ; c++) {
        str += this.cells[c][r] + " "
      }
      console.log(str)
    } 
  }
  //-----------
  consoleLog2() {
    let str = ""
    for (let r = 0 ; r < this.depth; r++){
      for ( let c = 0; c < this.depth ; c++) {
        str += this.cells[c][r] + ""
      }
    } 
    console.log(str)
  }

}

class Field {
  constructor(label, color) {
    this.cells = new Set();
    this.label = label
    this.color = color
  }
  addCell(cell) {
    this.cells.add(cell)
  }
  deleteCell(cell) {
    this.cells.delete(cell)
  }

}

//============================================================
class Cell {
  constructor (depth, r, c){
    this.value = 0;
    this.depth = depth;
    this.r = r;
    this.c = c;
    this.index = r * depth + c   // position in sudoku.cells_all
    this.fields = {}
    this.given = false   // clue of the puzzle, can not be changed by clicking
    this.solution = 0    // value in the solution, 0 = unknown
    this.wrong = 0       // wrong value entered by the player (shown red)
  }

  // is v a wrong entry for this cell? Uses the solution when known,
  // otherwise checks for a conflict with the cell's fields.
  isWrong(v) {
    if (this.solution != 0) {
      return v != this.solution
    }
    return !this.getPossibleValues().includes(v)
  }

  //-----------
  addField(field) {
    this.fields[field.label] = field
  }
  
  //-----------
  clear() {
    this.value = 0;
    this.wrong = 0;
  }

  //-----------
  fillPossibleValue(v) {
    this.value = v;
    this.wrong = 0;
  }

  //-----------
  getPossibleValues() 
  {
    let possible_values = []
    if (this.value == 0) {
      // init 
      let values = [this.depth+1]
      for (let i = 1; i < this.depth+1 ; i ++ ) {
        values[i] = true
      }
      // check fields
      for(let field of Object.values(this.fields)) {
        for (let cell of field.cells) {
          values[cell.value] = false;
        }
      }
      //update own data
      for (let i = 1; i < this.depth+1 ; i ++ ) {
        if (values[i]) {
          possible_values.push(i)
        }
      }

    }
    return possible_values
  }

  color() {
    let kleur = this.fields["square"].color
    if ("nrc" in this.fields) {
      // nrc window: box color mixed with a grey-lavender, clearly different
      // from the box but still light enough for the numbers
      kleur = kleur.map((v, i) => (v + NRC_TINT[i]) / 2)
    }
    return color(kleur[0], kleur[1], kleur[2])
  }

  //-----------
  toString() {
    if (this.value == 0) {
      return "."
    } else {
      return "" + this.value
    }
  }

  //compare
  compare(cell) {
    if(cell.r != this.r) {
      return cell.r - this.r
    } else {
      return cell.c - this.c
    }
  }
}

//============================================================
// colors for the text (on the light region colors below)
const CLUE_COLOR = [34, 34, 34]       // clue: near black
const ENTRY_COLOR = [10, 70, 175]     // your right entry: deep blue
const WRONG_COLOR = [185, 20, 20]     // your wrong entry: red
const SOLVED_COLOR = [10, 100, 40]    // your entries once the puzzle is solved: green
const CAND_COLOR = [95, 95, 95]    // small candidate numbers: grey
const NRC_TINT = [170, 165, 195]      // mixed into the box color of nrc cells
const NRC_EDGE_COLOR = [110, 40, 150] // outline of the nrc windows: purple

// soft pastel color for region i: hues spread by the golden ratio, so
// neighbouring boxes differ, all light enough for dark text. Returns [r, g, b].
function regionColor(i) {
  let h = (i * 0.618034 + 0.1) % 1
  return hslToRgb(h, 0.55, 0.88)
}

function hslToRgb(h, s, l) {
  let q = l < 0.5 ? l * (1 + s) : l + s - l * s
  let p = 2 * l - q
  function hue(t) {
    t = (t + 1) % 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255]
}

// number of set bits (candidates) in a mask
function bitCount(x) {
  x = x - ((x >>> 1) & 0x55555555)
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24
}

function arrayShuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
