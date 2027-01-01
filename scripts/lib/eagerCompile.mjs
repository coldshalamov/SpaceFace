// A browser compiles a function the first time it runs. The simulation worker starts while the title is
// still up, but almost nothing in it has run when the first raider thinks, rams and dies, so that first
// fight stopped for 35 to 70 ms at a time while its code was compiled. This line, as the first of the
// file, asks Chromium to compile every function as the file loads, on the worker's own thread behind the
// title. Other browsers read it as a comment. Never put it on a file the page loads: it would hold the
// title up for code that only the worker runs.
export const EAGER_COMPILE = '//# allFunctionsCalledOnLoad';
