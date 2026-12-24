import { IPC } from "../../common/constants";

export async function confirmPassword(password: string) {
  try {
    const response = await window.ipcRenderer.invoke(IPC.Login, {
      username: 'admin',
      password,
    });

    console.log('[Admin password check]', {
      code: response?.code,
      message: response?.msg,
    });

    return response?.code === 1;
  } catch (error) {
    console.error('[Admin password check failed]', error);
    return false;
  }
}