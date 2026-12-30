declare module '@mediapipe/tasks-vision/vision_wasm_module_internal.js' {
  /** Starts the face finder's engine. The library picks it up from `self.ModuleFactory`. */
  const createEngine: (options?: object) => Promise<object>;
  export default createEngine;
}
