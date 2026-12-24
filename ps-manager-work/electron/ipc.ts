
import { IPC } from "../../common/constants";

export async function confirmPassword(password: string) {
  try {
    const response = await window.ipcRenderer.invoke(IPC.Login, {
      username: 'admin',
      password,
    });

    return response?.code === 1;
  } catch (error) {
    console.error('Error confirming password:', error);
    return false;
  }
}
