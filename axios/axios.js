import axios from 'axios';
// import getToken from '../helpers/token.js'
import { catchApi,returnError } from '../helpers/axios.js';


var axiosInstance = axios.create({ baseURL: process.env.APP_API_URL });
axiosInstance.defaults.headers.common['timezone'] = Intl.DateTimeFormat().resolvedOptions().timeZone;

const apiGet = async (url, data = {}) => {
    return await axiosInstance.get(url, {
        params: data
    }).then(async response => {
        return response.data;
    }).catch(async error => {
        await catchApi(error);
        throw returnError(error);
    })
}

export {
    apiGet,
    axiosInstance,
}