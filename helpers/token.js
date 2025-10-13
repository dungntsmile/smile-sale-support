// export default getToken = (nameToken = 'access_token') => {
//   let dataToken = document.cookie.split(';');
//     nameToken += '=';
//     let token = '';
//     for(var i = 0; i <dataToken.length; i++) {
//         if(dataToken[i].includes(nameToken) == true){
//             token = dataToken[i];
//         }
//     }
//     if(token != ''){
//         token = token.split('=')[1];
//         return token;
//     }else{
//         return '';
//     }
// }
