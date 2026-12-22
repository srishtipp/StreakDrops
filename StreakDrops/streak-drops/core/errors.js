/** A domain failure a tool reports to the caller (becomes success:false, isError:true). */
export class ToolError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ToolError';
  }
}
