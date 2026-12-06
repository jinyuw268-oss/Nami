// The guidance code on the side of the plugin process can read and write the SIT output (02 Section 8.2).
const { stdin, stdout } = process;
stdin.pipe(stdout);
