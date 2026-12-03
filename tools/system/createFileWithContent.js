import fs from 'fs';
import path from 'path';

/**
 * Tool to create a file with specific content on the user's desktop.
 * @param {Object} args - { fileName: string, content: string }
 */
export default async function createFileWithContent(args, { home = process.env.USERPROFILE, open: openFile = null } = {}) {
  const { fileName, content } = args;
  
  if (!fileName) return { success: false, error: "Grace, Rocky needs a file name to create something." };
  
  console.log(`[Tool: createFileWithContent] Creating file: ${fileName}`);
  
  // Robust Desktop detection (handles OneDrive)
  let desktopPath = path.join(home, 'Desktop');
  if (!fs.existsSync(desktopPath)) {
    const oneDrivePath = path.join(home, 'OneDrive', 'Desktop');
    if (fs.existsSync(oneDrivePath)) {
      desktopPath = oneDrivePath;
    }
  }

  // Only a plain file name, created on the Desktop. The name comes from a language model; before this,
  // "..\\..\\somewhere\\file" wrote outside the Desktop folder.
  const name = String(fileName).trim();
  // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
  if (!name || name !== path.basename(name) || /[\\/]/.test(name) || name === '.' || name === '..' || /[<>:"|?*\u0000-\u001f]/.test(name)) {
    return { success: false, error: `Grace, "${fileName}" is not a plain file name. Rocky only creates files directly on the Desktop.` };
  }
  const filePath = path.join(desktopPath, name);
  if (path.dirname(path.resolve(filePath)) !== path.resolve(desktopPath)) {
    return { success: false, error: `Grace, Rocky only creates files directly on the Desktop.` };
  }
  
  try {
    const body = content == null ? '' : String(content);
    fs.writeFileSync(filePath, body);

    // Check the file is really there with everything written, rather than assuming.
    if (!fs.existsSync(filePath) || fs.statSync(filePath).size !== Buffer.byteLength(body)) {
      return { success: false, error: `Grace, Rocky wrote "${fileName}" but it is not complete on disk.` };
    }

    // Automatically open the file after creation (best effort; the file exists either way)
    if (openFile) openFile(filePath);
    else import('open').then(module => module.default(filePath)).catch(() => {});

    return `Grace, Rocky created "${fileName}" on your desktop and opened it for you. Amaze.`;
  } catch (error) {
    console.error(`[Tool: createFileWithContent] Error:`, error);
    return { success: false, error: `Grace, Rocky failed to create the file "${fileName}". The system is being stubborn.` };
  }
}
