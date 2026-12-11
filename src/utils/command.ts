/**
 * Runs an executable with arguments (no shell involved, so arguments need no quoting).
 * Rejects when the process exits with a non-zero code.
 */
export async function runCommand(command: string, args: string[]): Promise<string> {
    const { code, stdout, stderr } = await new Deno.Command(command, { args, stdout: "piped", stderr: "piped" }).output();
    const decoder = new TextDecoder();
    if (code !== 0) {
        throw new Error(`${command} exited with code ${code}: ${decoder.decode(stderr).trim()}`);
    }
    return decoder.decode(stdout);
}
