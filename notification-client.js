/* RenterHere authenticated email notification client.
   Uses the active Supabase session explicitly and refreshes once on an auth failure. */
(function (global) {
  function isUnauthorized(result) {
    if (!result) return false;
    var error = result.error;
    var status = error && error.context && error.context.status;
    if (status === 401 || status === 403) return true;
    var message = error && error.message ? error.message : "";
    return /\b401\b|invalid jwt|jwt expired|invalid session/i.test(message);
  }

  async function invoke(client, functionName, body) {
    if (!client || !client.auth || !client.functions) {
      return { data: null, error: { message: "Notification service is unavailable." } };
    }
    try {
      var sessionResult = await client.auth.getSession();
      var session = sessionResult && sessionResult.data && sessionResult.data.session;
      if (!session || !session.access_token) {
        var refreshResult = await client.auth.refreshSession();
        session = refreshResult && refreshResult.data && refreshResult.data.session;
      }
      if (!session || !session.access_token) {
        return { data: null, error: { message: "Your session expired. Please sign in again." } };
      }

      var token = session.access_token;
      var call = function () {
        return client.functions.invoke(functionName, {
          body: body,
          headers: { Authorization: "Bearer " + token }
        });
      };
      var result = await call();

      if (isUnauthorized(result)) {
        var renewed = await client.auth.refreshSession();
        var freshSession = renewed && renewed.data && renewed.data.session;
        if (freshSession && freshSession.access_token && freshSession.access_token !== token) {
          token = freshSession.access_token;
          result = await call();
        }
      }
      return result;
    } catch (error) {
      return {
        data: null,
        error: { message: error && error.message ? error.message : "Could not send the email notification." }
      };
    }
  }

  global.renterHereNotify = { invoke: invoke };
})(window);
