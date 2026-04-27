import axios from "axios";

/**
 * Fetch detail konsep for given nota ID from Nadine gateway
 */
export async function konsepDetail(id: string, token: string): Promise<any> {
  try {
    const API_URL = `https://service.kemenkeu.go.id/nadine-web/gateway/grid/konsepnaskah/DetailKonsepByNdId/${id}?tipedata=Konsep`;

    const response = await axios.get(API_URL, {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

    return response.data;
  } catch (error: any) {
    console.error("Error fetching konsep detail from Nadine:", error.message);
    throw new Error(error.response?.data?.message || error.message || "Failed to fetch konsep detail from Nadine");
  }
}
