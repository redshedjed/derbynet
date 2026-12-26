// Common ajax-handling functions for dashboard-like pages.  Looks for <reload/>
// elements to reload the page, and reports errors or failures via alerts.

g_action_url = "action.php";

// This variable gets set to true when leaving a page; it should prevent errors from
// showing for any in-flight ajax calls.
var g_unloading = false;

$(window).on("beforeunload", function() { g_unloading = true; });

// Note that this doesn't run if the $.ajax call has a 'success:' callback that
// generates an error.
//
// A call that says what went wrong itself sets own_failures: true in its
// options, and is left alone here.
$(document).ajaxSuccess(function(event, xhr, options, data) {
  if (options.own_failures) {
    return;
  }
  for (var i = 0; i < options.dataTypes.length; ++i) {
    if (options.dataTypes[i] == 'json') {
      if (data.hasOwnProperty('outcome') && data.outcome.hasOwnProperty('summary')
          && data.outcome.summary == 'failure') {
        console.log(data);
        alert("Action failed: " + data.outcome.description);
      }
      return;
    }
  }
  var fail = data.documentElement && data.documentElement.getElementsByTagName("failure");
  if (fail && fail.length > 0) {
    console.log(data);
    alert("Action failed: " + fail[0].textContent);
  }
});

// <reload/> element
//
// A call that says what went wrong itself sets own_failures: true in its
// options, and is left alone here.
$(document).ajaxSuccess(function(event, xhr, options, data) {
  if (options.own_failures) {
    return;
  }
  for (var i = 0; i < options.dataTypes.length; ++i) {
    if (options.dataTypes[i] == 'json') {
      if (data.hasOwnProperty('reload') && data.reload) {
        console.log(data);
        location.reload(true);
      }
      return;
    }
  }
	var reload = data.documentElement.getElementsByTagName("reload");
	if (reload && reload.length > 0) {
        console.log('ajaxSuccess event: reloading page');
		location.reload(true);
	}
});

$(document).ajaxError(function(event, jqXHR, ajaxSettings, thrownError) {
  // No answer at all (status 0) is a lost connection, which ajax-setup.js
  // rides out with a "Reconnecting" note instead of a pop-up.
  if (!g_unloading && jqXHR.status != 0) {
    console.log("ajaxError: " + thrownError);
    console.log(thrownError);
    console.log(jqXHR);
    console.log("Response text: " + jqXHR.responseText);
    console.log("ReadyState: " + jqXHR.readyState);
    console.log("status: " + jqXHR.status);
    console.log(event);
	alert("Ajax error: " + thrownError);
  }
});

