import { apiGet } from "../axios/axios.js";

export const getListData = async (query = {}) => {
    return await apiGet('/companies/find', query);
}