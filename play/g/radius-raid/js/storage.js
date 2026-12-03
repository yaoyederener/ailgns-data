/* AIL_LS_SAFE */ window.__ailMem=window.__ailMem||{};window.__ailStore=window.__ailStore||{getItem:function(k){return Object.prototype.hasOwnProperty.call(window.__ailMem,k)?window.__ailMem[k]:null;},setItem:function(k,v){window.__ailMem[k]=String(v);},removeItem:function(k){delete window.__ailMem[k];},clear:function(){window.__ailMem={};},getObject:function(k){var v=this.getItem(k);try{return v&&JSON.parse(v);}catch(e){return null;}},setObject:function(k,v){this.setItem(k,JSON.stringify(v));},removeObject:function(k){this.removeItem(k);}};function __ailLS(){try{var s=window.localStorage;if(s){s.getItem('__t');return s;}}catch(e){}return window.__ailStore;}
// local storage helpers - source: 
Storage.prototype.setObject = function( key, value ) {
	this.setItem( key, JSON.stringify( value ) );
}

Storage.prototype.getObject = function( key ) {
	var value = this.getItem( key );
	return value && JSON.parse( value );
}

Storage.prototype.removeObject = function( key ) {
	this.removeItem( key );
}

$.setupStorage = function() {
	$.storage = __ailLS().getObject( 'radiusraid' ) || {
		'mute': 0,
		'autofire': 0,
		'score': 0,
		'level': 0,		
		'rounds': 0,
		'kills': 0,
		'bullets': 0,
		'powerups': 0,		
		'time': 0
	};
};

$.updateStorage = function() {
	__ailLS().setObject( 'radiusraid', $.storage );
};

$.clearStorage = function() {
	__ailLS().removeObject( 'radiusraid' );
	$.setupStorage();
};