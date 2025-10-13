const returnError = (error) => {
    if(!error) return;
    return {
        data: error.response.data,
        status: error.response.status,
    }
}

const catchApi = async (error) => {
    let response = error.response;
    if(!response.data) {
        // Vue.prototype.$modalError.show(true)
    }
    if(!response) {
        errorFailed()
        return
    }
    const status = response.status
    const data = response.data.data
    
    switch (status) {
        case 403:
            break;
        case 422:
            error422(data.message)
            break;
        case 500:
            error500()
            break;
        case 401:
            error401()
            break;
    }
}

const error500 = () => {
    const message = 'System error, please try again later';
    console.log(message);
}

const error422 = (msg) => {
    const message = msg;
    console.log(message);
}
const error401 = (msg) => {
    const message = msg 
    console.log(message);
}

const errorFailed = () => {
    const message = 'System under maintenance';
    console.log(message);
    
}

export {
    catchApi,
    returnError,
}
