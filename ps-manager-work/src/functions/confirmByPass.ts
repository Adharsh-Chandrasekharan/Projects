
import { IPC } from '../../common/constants';

export async function confirmPassword(password: string): Promise<boolean> {
  try {
    const response = await window.ipcRenderer.invoke(
      IPC.VerifyPassword,
      { password }
    );

    return response?.code === 1 && response?.msg?.valid === true;
  } catch (error) {
    console.error('Password verification failed:', error);
    return false;
  }
}
