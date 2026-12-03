'use strict';

function createMetroDevConfigMiddleware(middleware, developmentOrigin) {
  return (request, response, next) => {
    if (request.url === '/school-app/dev-config') {
      response.statusCode = 200;
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({developmentOrigin}));
      return;
    }
    return middleware(request, response, next);
  };
}

module.exports = {createMetroDevConfigMiddleware};
