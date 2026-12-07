declare module 'bwip-js' {
  const bwipjs: {
    toBuffer(opts: { bcid: string; text: string; scale?: number; height?: number; includetext?: boolean }): Promise<Buffer>;
  };
  export default bwipjs;
}
