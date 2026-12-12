<script lang="ts">
	import Dialog from '@smui/dialog';
	import IconButton from '@smui/icon-button';
	import TopAppBar, * as TAB from '@smui/top-app-bar';
	import { refreshAll } from '$app/navigation';
	import '#lib/app.scss';
	import { initialAuthPassword, reAuthenticateCallback } from '#lib/auth.ts';
	import Authenticate from '#lib/Authenticate.svelte';
	import { loading } from '#lib/form.ts';
	import LoadingRing from '#lib/LoadingRing.svelte';

	interface Props {
		children?: import('svelte').Snippet;
	}

	let { children }: Props = $props();

	let topAppBar: TopAppBar | undefined = $state();
</script>

<TopAppBar bind:this={topAppBar} variant="fixed">
	<TAB.Row>
		<TAB.Section>
			<TAB.Title>Dial-A-Carol</TAB.Title>
		</TAB.Section>
		<TAB.Section align="end" toolbar style="overflow-x: hidden;">
			<LoadingRing loading={$loading} />
			<IconButton
				class="material-icons"
				aria-label="View map"
				title="View map"
				onclick={() => {
					open('/', '_blank');
				}}
			>
				map
			</IconButton>
			<IconButton
				class="material-icons"
				aria-label="Logout"
				title="Logout"
				onclick={() => {
					$initialAuthPassword = undefined;
				}}
			>
				logout
			</IconButton>
			<IconButton
				class="material-icons"
				aria-label="Refresh"
				title="Refresh"
				onclick={() => {
					loading.set(true);
					refreshAll().finally(() => {
						loading.set(false);
					});
				}}
			>
				refresh
			</IconButton>
		</TAB.Section>
	</TAB.Row>
</TopAppBar>

<TAB.AutoAdjust
	{topAppBar}
	style="max-width: 90%; margin: 0 auto;"
	class={!$initialAuthPassword ? 'center' : undefined}
>
	{#if $initialAuthPassword}
		{@render children?.()}
	{:else}
		<Authenticate />
	{/if}
</TAB.AutoAdjust>

<Dialog
	open={$reAuthenticateCallback !== undefined}
	scrimClickAction=""
	escapeKeyAction=""
	onSMUIDialogClosed={() => {
		$reAuthenticateCallback?.(undefined);
	}}
>
	{#key $reAuthenticateCallback}
		<Authenticate cancelable />
	{/key}
</Dialog>

<style lang="scss">
	:global(main form > .mdc-dialog__title::before) {
		// quick fix to make the auth form centered since it's not in a dialog
		height: 0;
	}

	:global(main.center) {
		box-sizing: border-box;
		display: grid;
		height: 100%;
		place-content: center;
	}
</style>
