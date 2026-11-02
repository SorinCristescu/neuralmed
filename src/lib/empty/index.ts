// An empty module for the browser bundle (next.config turbopack.resolveAlias).
// Whereby's optional camera-effects package (an Emscripten build) references
// Node's «fs», which never runs in the browser (#253).
export {};
