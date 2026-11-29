import { spawnSync } from 'node:child_process';
import { realpathSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const disk = realpathSync(process.argv[2] || path.join(root, 'tools/source-linux.ext2'));
const output = path.resolve(process.argv[3] || path.join(root, 'public/debian-9p'));
mkdirSync(output, { recursive: true });
function run(args, timeout = 300_000) {
    const result = spawnSync('docker', args, { stdio: 'inherit', timeout });
    if (result.error) {
        console.error(`Docker command failed: ${result.error.message}. Check that your Docker engine is responsive.`);
        process.exit(1);
    }
    if (result.status !== 0) process.exit(result.status || 1);
}
// A stopped or unresponsive engine should not leave conversion hanging indefinitely.
run(['info', '--format', '{{.ServerVersion}}'], 15_000);
run(['build', '-t', 'rise-rootfs-tools', '-f', path.join(root, 'tools/Dockerfile.rootfs'), path.join(root, 'tools')]);
run(['run', '--rm', '--network', 'none', '--mount', `type=bind,src=${disk},dst=/disk.ext2,readonly`, '--mount', `type=bind,src=${output},dst=/output`, 'rise-rootfs-tools']);
